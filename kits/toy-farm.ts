// Build My Farm's toy farm (kits/toy-farm.md): its buildings, crops, goods, furniture, trees and cars, their pictures, and its animals.
//   ASSET_TOOLING_BLENDER=<blender> bun kits/toy-farm.ts
// One external.blender.script@1 run of recipes/toy_farm.py writes every piece as a node of one GLB and renders the icon sheet.
// Each animal is a run of recipes/toy_animals.py over the animal animation kit's own rig, gaits and behaviours; its clips are then measured
// on the finished GLB (asset-tooling's src/animal-animations.ts), and a sliding foot, a wrong speed or an open loop fails the build.
// Everything is checked through scene.import.gltf@2, exported as a gltf-resources-v1 bundle in target/kits/toy-farm and written once more as
// the single meshopt files the apps load, which go to assets/kits/toy-farm.
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { ALL_EXTENSIONS, Logger, MeshoptDecoder, MeshoptEncoder, NodeIO, meshopt, prune, weld } from "asset-tooling/gltf.ts";
import { animalCatalogue, measureAnimal, type AnimalCatalogue, type AnimalObservations } from "asset-tooling/animal-animations.ts";
import { ANIMATION_CATALOGUE_ATTACHMENT } from "asset-tooling/animation-catalogue.ts";
import { GLTF_RESOURCES_BUNDLE_ALLOWED_VALIDATOR_WARNINGS, GLTF_RESOURCES_BUNDLE_PROFILE } from "asset-tooling/asset-bundle.ts";
import { resolveAssetObject, storeAssetObject } from "asset-tooling/asset-store.ts";
import { blenderScriptSpec } from "asset-tooling/blender-script-spec.ts";
import { canonicalJson } from "asset-tooling/canonical.ts";
import { readKitRecipe, runGameKit, TOOLING } from "asset-tooling/game-kit.ts";
import { sha256Bytes } from "asset-tooling/hash.ts";
import { buildKitPart, exportKitBundle } from "asset-tooling/kit-bundle.ts";
import type { AssetRef } from "asset-tooling/operations.ts";

/** What the kit may cost: materials, megabytes of textures on the graphics card and of download. */
export const BUDGET = { materials: 1, textureMemoryMB: 0, downloadMB: 9 };
const RECIPES = path.join(import.meta.dirname, "recipes");
/** The name of the kit, in its keys and its folder. */
export const TOY_FARM_KIT = "toy-farm";
export const TOY_FARM_PIECES_KEY = "toy-farm.pieces";
export const TOY_FARM_TAR_NAME = "toy-farm.tar";
export const TOY_FARM_GLB_NAME = "toy-farm.pieces.glb";
/** The furniture, floors and walls, apart: a player who never goes indoors never downloads them. */
export const TOY_FARM_HOME_NAME = "toy-farm.home.glb";
const indoors = (piece: string) => piece.startsWith("home-");
export const TOY_FARM_ICONS_NAME = "toy-farm.icons.webp";
export const TOY_FARM_DESCRIPTOR_NAME = "toy-farm.descriptor.json";
export const TOY_FARM_DESCRIPTOR_SCHEMA = "toy-farm-descriptor-v1";
export const TOY_FARM_DESCRIPTOR_ATTACHMENT = "toy-farm-descriptor";
const FARM_RECIPE = { script: "toy_farm.py", shapes: "raid_settlement_shapes.py", goods: "toy_farm_goods.py", structures: "farm_structures.py" } as const;
const ANIMAL_RECIPE = { script: "toy_animals.py", rig: "animal_rig.py", clips: "animal_clips.py", behaviours: "animal_behaviours.py", birds: "animal_birds.py" } as const;
const GAITS = "adapters/blender/animal-gaits.json";

export const TOY_ANIMALS = [
  { animal: "cow", label: "Toy cow" }, { animal: "calf", label: "Toy calf" }, { animal: "dog", label: "Toy dog" }, { animal: "cat", label: "Toy cat" }, { animal: "hen", label: "Toy hen" }, { animal: "chick", label: "Toy chick" },
] as const;
export type ToyAnimal = (typeof TOY_ANIMALS)[number]["animal"];
export const toyAnimalKey = (animal: ToyAnimal) => `toy-farm.animal.${animal}`;

/** What the recipe says of a piece: its size, and the numbers a game needs, such as where a door hangs. */
export type FarmPiece = { triangles: number; bounds: { min: number[]; max: number[] } } & Record<string, unknown>;
type IconSheet = { edge: number; columns: number; rows: number; cells: Record<string, [number, number]>; webp: string };

const SOURCES: AnimalCatalogue["sources"] = {
  "animal-animations": { title: "Original: the gait tables and behaviours of the animal animation kit, planned for the toys' own legs", licence: "original", url: "https://github.com/moenarch-games/my-farm/blob/main/kits/toy-farm.md" },
};

async function recipe<K extends string>(files: Record<K, string>) {
  const read = Object.fromEntries(await Promise.all(Object.entries<string>(files).map(async ([input, file]) => [input, { file, ...(await readKitRecipe(RECIPES, file)) }] as const))) as Record<K, { file: string; bytes: Buffer; sha256: string; blenderVersion: string }>;
  const all = Object.values(read) as (typeof read)[K][];
  return {
    read, files: Object.fromEntries(all.map(({ file, bytes }) => [file, bytes])),
    inputs: Object.fromEntries(Object.entries(read).map(([input, value]) => [input, { path: (value as (typeof read)[K]).file, sha256: (value as (typeof read)[K]).sha256 }])),
    lineage: Object.fromEntries(all.map(({ file, sha256 }) => [existsSync(path.join(RECIPES, file)) ? `kits/recipes/${file}` : `asset-tooling/adapters/blender/${file}`, sha256])),
  };
}

export async function buildToyFarm({ outDir, only, log = () => {} }: { outDir: string; only?: readonly ToyAnimal[]; log?: (line: string) => void }) {
  const root = path.resolve(outDir);
  await mkdir(root, { recursive: true });
  const farm = await recipe(FARM_RECIPE), beasts = await recipe(ANIMAL_RECIPE);
  const gaits = await readFile(path.join(TOOLING, GAITS)), blenderVersion = farm.read.script.blenderVersion;

  log("lay the pieces and draw their pictures (external.blender.script@1 toy_farm.py, scene.import.gltf@2)");
  const part = await buildKitPart(root, {
    workspace: path.join(root, "pieces"), files: farm.files,
    spec: blenderScriptSpec({ assetId: TOY_FARM_PIECES_KEY, inputs: farm.inputs as never, blenderVersion, arguments: { schemaVersion: 1 }, output: "toy-farm.glb" }),
  });
  const { pieces, icons } = part.observations as { pieces: Record<string, FarmPiece>; icons: IconSheet };
  const sheet = Buffer.from(icons.webp, "base64");
  await writeFile(path.join(root, TOY_FARM_ICONS_NAME), sheet);

  const animals = await Promise.all(TOY_ANIMALS.filter(({ animal }) => !only || only.includes(animal)).map(async ({ animal, label }) => {
    log(`make ${toyAnimalKey(animal)} (toy_animals.py)`);
    const { asset, document, observations } = await buildKitPart(root, {
      workspace: path.join(root, "animals", animal), files: { ...beasts.files, "animal-gaits.json": gaits },
      spec: blenderScriptSpec({
        assetId: toyAnimalKey(animal), inputs: { ...beasts.inputs, gaits: { path: "animal-gaits.json", sha256: sha256Bytes(gaits) } } as never, blenderVersion: beasts.read.script.blenderVersion,
        arguments: { schemaVersion: 1, animal }, output: `${animal}.glb`,
      }),
      allowedValidatorWarnings: [...GLTF_RESOURCES_BUNDLE_ALLOWED_VALIDATOR_WARNINGS],
    });
    const facts = observations as unknown as AnimalObservations & { looks: Record<string, number> };
    const measured = measureAnimal(document, facts), key = toyAnimalKey(animal);
    return { key, animal, label, asset, facts, measured, catalogue: animalCatalogue({ entry: `${key}/default`, facts, measured, kit: TOY_FARM_KIT, sources: SOURCES }) };
  }));
  const problems = animals.flatMap(({ measured }) => Object.values(measured).flatMap((clip) => clip.problems));
  if (problems.length) throw new Error(`a viewer would notice:\n${problems.join("\n")}`);

  const descriptor = {
    schema: TOY_FARM_DESCRIPTOR_SCHEMA, units: "metre", tile: { width: 1, depth: 1 }, roomTile: 0.64, up: "+Y", facing: "+Z", handedness: "right",
    origin: "footprint-ground-center, or where a moving part turns", glow: "1 - alpha of COLOR_0", collision: "none", stateAuthority: "consumer", pieces,
    icons: { file: TOY_FARM_ICONS_NAME, edge: icons.edge, columns: icons.columns, rows: icons.rows, cells: icons.cells },
    animals: Object.fromEntries(animals.map(({ animal, label, facts, measured }) => [animal, {
      label, file: `${toyAnimalKey(animal)}.glb`, profile: facts.profile, heightMetres: facts.height, looks: facts.looks, joints: facts.joints.length, sockets: facts.sockets,
      clips: Object.keys(facts.clips), worstSlideMetres: +Math.max(...Object.values(measured).map((clip) => clip.slideMetres)).toFixed(4),
    }])),
  };
  const store = async (bytes: Uint8Array, kind: string, mediaType: string) => (await storeAssetObject(root, { bytes, kind, mediaType })).asset as AssetRef;
  const bytes = Buffer.from(`${canonicalJson(descriptor as never)}\n`);
  await writeFile(path.join(root, TOY_FARM_DESCRIPTOR_NAME), bytes);
  const attachments = [await store(bytes, TOY_FARM_DESCRIPTOR_ATTACHMENT, "application/json")];
  for (const { key, catalogue } of animals) {
    const text = Buffer.from(`${canonicalJson(catalogue as never)}\n`);
    await writeFile(path.join(root, `${key}.${ANIMATION_CATALOGUE_ATTACHMENT}.json`), text);
    attachments.push(await store(text, ANIMATION_CATALOGUE_ATTACHMENT, "application/json"));
  }
  const packed = await exportKitBundle(root, {
    tarName: TOY_FARM_TAR_NAME, log,
    invocation: {
      parameters: { profile: GLTF_RESOURCES_BUNDLE_PROFILE, assets: [
        { key: TOY_FARM_PIECES_KEY, variant: "default", attachments: [{ name: TOY_FARM_DESCRIPTOR_ATTACHMENT }] },
        ...animals.map(({ key }) => ({ key, variant: "default", attachments: [{ name: ANIMATION_CATALOGUE_ATTACHMENT }] })),
      ] },
      inputs: { assets: [part.asset, ...animals.map(({ asset }) => asset)], attachments },
    },
  });

  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
  const write = async (asset: AssetRef, name: string, keep?: (piece: string) => boolean) => {
    const document = (await io.readBinary(new Uint8Array(await resolveAssetObject(root, asset)))).setLogger(new Logger(Logger.Verbosity.WARN));
    for (const node of keep ? document.getRoot().listNodes() : []) if (!keep!(node.getName())) { node.getMesh()?.dispose(); node.dispose(); }
    // One grid for all pieces, so that neighbours still meet.
    await document.transform(prune(), weld(), meshopt({ encoder: MeshoptEncoder, level: keep ? "medium" : "high", ...(keep ? { quantizationVolume: "scene" as const } : {}) }));
    const glb = await io.writeBinary(document);
    await writeFile(path.join(root, name), glb);
    log(`${name}: ${(glb.byteLength / 1e3).toFixed(0)} kB`);
    return glb.byteLength;
  };
  const downloads: Record<string, number> = { [TOY_FARM_ICONS_NAME]: sheet.byteLength, [TOY_FARM_GLB_NAME]: await write(part.asset, TOY_FARM_GLB_NAME, (piece) => !indoors(piece)), [TOY_FARM_HOME_NAME]: await write(part.asset, TOY_FARM_HOME_NAME, indoors) };
  for (const { key, asset } of animals) downloads[`${key}.glb`] = await write(asset, `${key}.glb`);
  return {
    ...packed, descriptor, downloads, animals,
    lineage: {
      kit: TOY_FARM_KIT, descriptor: attachments[0], pieces: part.asset, animals: Object.fromEntries(animals.map(({ animal, asset }) => [animal, asset])),
      recipe: { ...farm.lineage, ...beasts.lineage, [`asset-tooling/${GAITS}`]: sha256Bytes(gaits), blenderVersion }, downloads,
      provenance: "procedural: original scripted geometry and clips, no imported meshes, no third-party assets, no textures",
    },
  };
}

if (import.meta.main) {
  await runGameKit({
    repository: path.join(import.meta.dirname, ".."), name: TOY_FARM_KIT, budget: BUDGET, build: buildToyFarm,
    files: ({ downloads, animals }) => [TOY_FARM_DESCRIPTOR_NAME, ...Object.keys(downloads), ...animals.map(({ key }) => `${key}.${ANIMATION_CATALOGUE_ATTACHMENT}.json`)],
  });
}
