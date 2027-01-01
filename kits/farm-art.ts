// Build what My Farm draws beside the toy farm (kits/farm-art.md): Wheat and Corn, the tilled soil and the harvest effects.
//   ASSET_TOOLING_BLENDER=<blender> bun kits/farm-art.ts
// The plants are asset-tooling's Wheat and Corn recipes (src/wheat-recipes.ts, src/corn-recipes.ts), one Blender run a stage; a ripe plant
// gets its leaves from LEAVES here. The soil is tilled-soil.ts. The effects are the quiet variants of two of asset-tooling's feedback
// kits (src/feedback-kits.ts), each as a strip of pictures, one still picture, a sound and a JSON file with their times.
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolveAssetObject, storeAssetObject } from "asset-tooling/asset-store.ts";
import { CORN_PRESETS, createCornAssetSpec, readCornRecipeSource } from "asset-tooling/corn-recipes.ts";
import { FEEDBACK_KIT_PRESETS, executeFeedbackKitRecipe } from "asset-tooling/feedback-kits.ts";
import { runGameKit } from "asset-tooling/game-kit.ts";
import { executeGltfBaseColorOperation } from "asset-tooling/gltf-material-operations.ts";
import { sha256Bytes } from "asset-tooling/hash.ts";
import { executeImageEncodePngOperation } from "asset-tooling/image-codec-operations.ts";
import { RGBA8_IMAGE_MEDIA_TYPE, encodeRgba8Image } from "asset-tooling/image-rgba8.ts";
import { buildKitPart } from "asset-tooling/kit-bundle.ts";
import { createAssetRef, type AssetRef } from "asset-tooling/operations.ts";
import { generateLinearGradientRgba8 } from "asset-tooling/procedural-image.ts";
import { WHEAT_PRESETS, createWheatAssetSpec, readWheatRecipeSource } from "asset-tooling/wheat-recipes.ts";
import { tilledSoil, type Picture } from "./tilled-soil.ts";

/** The name of the kit and of its folder. */
export const FARM_ART_KIT = "farm-art";
/** Leaves of a ripe plant, sRGB from one end of the picture on them to the other: golden for Wheat, lime for Corn, so that the two never look alike. */
const LEAVES = {
  wheat: [[222, 152, 36, 255], [252, 208, 84, 255]],
  corn: [[96, 160, 40, 255], [178, 214, 86, 255]],
} as const;
const EFFECTS = [FEEDBACK_KIT_PRESETS.harvest, FEEDBACK_KIT_PRESETS.uiReward];
const EFFECT_STRENGTH = "subtle";

type Atlas = { width: number; height: number; sprites: { frame: { timeMs: number; durationMs: number }; empty: boolean; rect: unknown; trimOffset: unknown; sourceSize: unknown }[] };

export async function buildFarmArt({ outDir, log = () => {} }: { outDir: string; log?: (line: string) => void }) {
  const root = path.resolve(outDir);
  await mkdir(root, { recursive: true });
  const files: Record<string, string> = {};
  const write = async (name: string, bytes: Uint8Array) => { await writeFile(path.join(root, name), bytes); files[name] = sha256Bytes(bytes); };
  const png = async (source: AssetRef) => createAssetRef((await executeImageEncodePngOperation(root, { inputs: { source } })).outputs.output);
  const store = async (picture: Picture) => (await storeAssetObject(root, { bytes: encodeRgba8Image(picture), kind: "image", mediaType: RGBA8_IMAGE_MEDIA_TYPE })).asset as AssetRef;

  const wheat = await readWheatRecipeSource(), corn = await readCornRecipeSource(), { blenderVersion } = wheat;
  const crops = {
    wheat: {
      files: { "wheat.py": wheat.bytes },
      spec: (stage: "early" | "mature") => createWheatAssetSpec({ assetId: `wheat.${stage}`, parameters: WHEAT_PRESETS[stage], scriptSha256: wheat.sha256, blenderVersion }),
    },
    corn: {
      files: { "corn.py": corn.bytes, "wheat.py": wheat.bytes },
      spec: (stage: "early" | "mature") => createCornAssetSpec({ assetId: `corn.${stage}`, parameters: CORN_PRESETS[stage], scriptSha256: corn.sha256, authoringSha256: wheat.sha256, blenderVersion }),
    },
  };
  for (const crop of ["wheat", "corn"] as const) {
    log(`grow ${crop} (external.blender.script@1 ${crop}.py)`);
    const [early, mature] = await Promise.all((["early", "mature"] as const).map((stage) =>
      buildKitPart(root, { workspace: path.join(root, crop, stage), files: crops[crop].files, spec: crops[crop].spec(stage), use: "source" })));
    const [startColor, endColor] = LEAVES[crop];
    const leaves = await png(await store(generateLinearGradientRgba8({ width: 8, height: 32, direction: "vertical", startColor, endColor })));
    const ripe = await executeGltfBaseColorOperation(root, {
      inputs: { source: mature!.asset, "base-color": leaves },
      parameters: {
        materialName: `${crop}-foliage`, baseColorFactor: [1, 1, 1, 1], texCoord: 0, alpha: { mode: "OPAQUE" },
        sampler: { magFilter: "linear", minFilter: "linear", wrapS: "clamp-to-edge", wrapT: "clamp-to-edge" },
      },
    });
    await write(`${crop}-early.glb`, await resolveAssetObject(root, early!.asset));
    await write(`${crop}-mature-straw.glb`, await resolveAssetObject(root, createAssetRef(ripe.outputs.output)));
  }

  log("till the soil (tilled-soil.ts)");
  for (const [channel, picture] of Object.entries(tilledSoil())) {
    await write(`soil-tilled-shallow-${channel}.png`, await resolveAssetObject(root, await png(await store(picture))));
  }

  for (const preset of EFFECTS) {
    log(`draw and sound ${preset.kit} (feedback-kits.ts)`);
    const { kit, manifest } = await executeFeedbackKitRecipe(root, preset);
    const { audio, endMs, visual } = manifest.variants[EFFECT_STRENGTH], name = `${preset.kit}.${EFFECT_STRENGTH}`;
    const { width, height, sprites } = JSON.parse((await resolveAssetObject(root, visual.atlas)).toString("utf8")) as Atlas;
    await write(`${name}.wav`, await resolveAssetObject(root, audio.cue));
    await write(`${name}.atlas.png`, await resolveAssetObject(root, await png(visual.image)));
    await write(`${name}.reduced-motion.png`, await resolveAssetObject(root, await png(visual.reducedMotion.image)));
    await write(`${name}.json`, Buffer.from(`${JSON.stringify({
      schemaVersion: 1, kit: preset.kit, intensity: EFFECT_STRENGTH, kitSha256: kit.sha256, atlasSha256: visual.atlas.sha256,
      concurrency: manifest.concurrency, endMs, audio: { file: `${name}.wav`, onsetMs: audio.onsetMs, durationMs: audio.durationMs },
      visual: {
        file: `${name}.atlas.png`, reducedMotionFile: `${name}.reduced-motion.png`, onsetMs: visual.onsetMs, width, height,
        frames: sprites.map(({ frame, empty, rect, trimOffset, sourceSize }) => ({ timeMs: frame.timeMs, durationMs: frame.durationMs, empty, rect, trimOffset, sourceSize })),
      },
    }, null, 2)}\n`));
  }

  return {
    // The apps load single files: nothing is packed, and runGameKit takes `files` from beside the folder named here.
    bundleDir: path.join(root, "bundle"), exportRefPath: path.join(root, "export.ref.json"), files,
    lineage: {
      kit: FARM_ART_KIT,
      recipe: {
        "asset-tooling/adapters/blender/wheat.py": wheat.sha256, "asset-tooling/adapters/blender/corn.py": corn.sha256, blenderVersion,
        "kits/tilled-soil.ts": sha256Bytes(await readFile(path.join(import.meta.dirname, "tilled-soil.ts"))),
      },
      provenance: "procedural: original scripted geometry, pictures and sounds, no third-party assets",
    },
  };
}

if (import.meta.main) await runGameKit({ repository: path.join(import.meta.dirname, ".."), name: FARM_ART_KIT, build: buildFarmArt, files: ({ files }) => Object.keys(files) });
