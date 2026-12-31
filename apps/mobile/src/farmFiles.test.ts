import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

// `bun run stage:mobile` makes these files; CI does it before it runs the tests.
const assets = path.join(import.meta.dir, "../assets/farm");
const files = await readdir(assets, { recursive: true }).catch(() => []);
const models = files.filter((file) => file.endsWith(".glb"));

test.skipIf(models.length === 0)("every model of the phone opens without an unpacker, a picture or a page", async () => {
  for (const file of models) {
    const bytes = await readFile(path.join(assets, file));
    const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, "");
    expect(scene.children.length + animations.length).toBeGreaterThan(0);
  }
});

test.skipIf(models.length === 0)("still pieces are in metres already, so that the phone need not compute them", async () => {
  const pieces = await readFile(path.join(assets, "farm-kits/toy-farm/toy-farm.pieces.glb"));
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(pieces).buffer, "");
  scene.updateMatrixWorld(true);
  const barn = scene.getObjectByName("barn-0");
  expect(barn?.matrixWorld.toArray()).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
});
