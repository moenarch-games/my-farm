import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Matrix4, type Mesh } from "three";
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

test.skipIf(models.length === 0)("every still piece is in metres already and as large as the kit says", async () => {
  const kit = path.join(assets, "farm-kits/toy-farm");
  const { pieces } = JSON.parse(await readFile(path.join(kit, "toy-farm.descriptor.json"), "utf8")) as {
    pieces: Record<string, { bounds: { min: number[]; max: number[] } }>;
  };
  let checked = 0;
  for (const file of ["toy-farm.pieces.glb", "toy-farm.home.glb"]) {
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(await readFile(path.join(kit, file))).buffer, "");
    scene.updateMatrixWorld(true);
    scene.traverse((node) => {
      if (!(node as Mesh).isMesh) return;
      expect(node.matrixWorld.equals(new Matrix4())).toBe(true);
      const { geometry } = node as Mesh;
      geometry.computeBoundingBox();
      const { min, max } = pieces[node.name].bounds;
      const found = [...geometry.boundingBox!.min.toArray(), ...geometry.boundingBox!.max.toArray()];
      [...min, ...max].forEach((edge, index) => expect(Math.abs(found[index] - edge), `${node.name} ${index}`).toBeLessThan(0.02));
      checked += 1;
    });
  }
  expect(checked).toBeGreaterThan(100);
});
