// Stages the Farm's artwork for the phone into apps/mobile/assets/farm, out of the very files the web
// app loads. The app's JavaScript engine has no WebAssembly, so nothing there can unpack meshopt or
// Basis: here the models are unpacked, still pieces are put into metres, and pictures become PNG.
// The Crops' small materials become colours in the vertices, so that a plant is one draw call.
//
// Metro only bundles files that are named in the code, so this also writes the list of them,
// apps/mobile/src/farmFiles.generated.ts. Run it before the app is started or built:
//
//   node scripts/stage-mobile-art.mjs
import { Buffer } from "node:buffer";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO, VertexLayout } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, flatten, join, prune } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";
import sharp from "sharp";

await import("./stage-farm-kits.mjs");
await import("./verify-farm-art.mjs");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(root, "apps/web/public");
const to = path.join(root, "apps/mobile/assets/farm");
/** People are small on a phone: half the web's picture of them is plenty. */
const ATLAS_WIDTH = 1024;
const ART = ["wheat-early.glb", "wheat-mature-straw.glb", "corn-early.glb", "corn-mature-straw.glb", ...["color", "normal", "roughness"].map((channel) => `soil-tilled-shallow-${channel}.png`)];

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder }).setVertexLayout(VertexLayout.SEPARATE);

function dropExtensions(document, names) {
  for (const extension of document.getRoot().listExtensionsUsed()) if (names.includes(extension.extensionName)) extension.dispose();
}

/** A kit's model without its packing. The people's picture is staged on its own. */
async function plainKitModel(file) {
  const document = await io.read(file);
  for (const texture of document.getRoot().listTextures()) texture.dispose();
  const still = document.getRoot().listSkins().length === 0 && document.getRoot().listMeshes().length > 0 && !path.basename(file).startsWith("toy-people");
  if (still) {
    // Positions in metres, in the piece's own frame, as the scene wants them.
    await document.transform(dequantize({ pattern: /^POSITION$/ }));
    for (const node of document.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      const matrix = node.getWorldMatrix();
      for (const primitive of mesh.listPrimitives()) {
        // Pieces may share their positions, each under its own matrix.
        const position = primitive.getAttribute("POSITION").clone();
        primitive.setAttribute("POSITION", position);
        const point = [0, 0, 0];
        for (let index = 0; index < position.getCount(); index += 1) {
          position.getElement(index, point);
          position.setElement(index, [0, 1, 2].map((row) => matrix[row] * point[0] + matrix[4 + row] * point[1] + matrix[8 + row] * point[2] + matrix[12 + row]));
        }
      }
      node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    }
    await document.transform(prune({ keepLeaves: true, keepAttributes: true, keepExtras: true }));
  }
  dropExtensions(document, ["EXT_meshopt_compression", "KHR_texture_basisu"]);
  return io.writeBinary(document);
}

const linear = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

/** A Crop as one mesh whose materials' colours lie in the vertices. */
async function plainCrop(bytes) {
  const document = await io.readBinary(bytes);
  const [buffer] = document.getRoot().listBuffers();
  const plain = document.createMaterial("crop").setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true);
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const material = primitive.getMaterial();
      const factor = material.getBaseColorFactor();
      const picture = material.getBaseColorTexture();
      const pixels = picture ? await sharp(picture.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true }) : null;
      const uv = primitive.getAttribute("TEXCOORD_0");
      const count = primitive.getAttribute("POSITION").getCount();
      const colours = new Float32Array(count * 3);
      for (let index = 0; index < count; index += 1) {
        for (let part = 0; part < 3; part += 1) {
          let colour = factor[part];
          if (pixels) {
            const { width, height, channels } = pixels.info;
            const [u, v] = uv.getElement(index, []);
            const column = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
            const row = Math.min(height - 1, Math.max(0, Math.floor(v * height)));
            colour *= linear(pixels.data[(row * width + column) * channels + part] / 255);
          }
          colours[index * 3 + part] = colour;
        }
      }
      primitive.setAttribute("COLOR_0", document.createAccessor().setType("VEC3").setArray(colours).setBuffer(buffer));
      primitive.setAttribute("TEXCOORD_0", null);
      primitive.setMaterial(plain);
    }
  }
  await document.transform(flatten(), join(), prune());
  return io.writeBinary(document);
}

/** The first picture of a KTX2 file, unpacked by the transcoder that three.js brings along. */
async function pictureOfKtx2(bytes) {
  const require = createRequire(path.join(root, "apps/mobile/package.json"));
  const folder = path.dirname(require.resolve("three/examples/jsm/libs/basis/basis_transcoder.js"));
  const script = await readFile(path.join(folder, "basis_transcoder.js"), "utf8");
  const BASIS = new Function("require", "__dirname", `${script}; return BASIS;`)(require, folder);
  const basis = await BASIS({ wasmBinary: await readFile(path.join(folder, "basis_transcoder.wasm")) });
  basis.initializeBasis();
  const file = new basis.KTX2File(new Uint8Array(bytes));
  try {
    const { cTFRGBA32: rgba } = basis.transcoder_texture_format;
    if (!file.isValid() || !file.startTranscoding()) throw new Error("The people's picture cannot be unpacked");
    const pixels = new Uint8Array(file.getImageTranscodedSizeInBytes(0, 0, 0, rgba.value));
    if (!file.transcodeImage(pixels, 0, 0, 0, rgba.value, 0, -1, -1)) throw new Error("The people's picture cannot be unpacked");
    return sharp(pixels, { raw: { width: file.getWidth(), height: file.getHeight(), channels: 4 } }).removeAlpha();
  } finally {
    file.close();
    file.delete();
  }
}

const staged = [];
async function stage(file, bytes) {
  await mkdir(path.dirname(path.join(to, file)), { recursive: true });
  await writeFile(path.join(to, file), bytes);
  staged.push([file, bytes.length]);
}

await rm(to, { recursive: true, force: true });
for (const release of (await readdir(path.join(from, "farm-kits"))).sort()) {
  for (const file of (await readdir(path.join(from, "farm-kits", release))).filter((name) => !name.startsWith(".")).sort()) {
    const source = path.join(from, "farm-kits", release, file);
    const bytes = await readFile(source);
    const name = `farm-kits/${release}/${file}`;
    if (file.endsWith(".glb")) await stage(name, await plainKitModel(source));
    else if (file.endsWith(".ktx2")) await stage(`farm-kits/${release}/${release}.picture.png`, await (await pictureOfKtx2(bytes)).resize({ width: ATLAS_WIDTH }).png({ compressionLevel: 9 }).toBuffer());
    else if (file.endsWith(".webp")) await stage(name.replace(/webp$/, "png"), await sharp(bytes).png({ palette: true, quality: 90, compressionLevel: 9 }).toBuffer());
    else await stage(name, Buffer.from(JSON.stringify(JSON.parse(bytes.toString("utf8")))));
  }
}
for (const file of ART) {
  const bytes = await readFile(path.join(from, "farm-art", file));
  await stage(`farm-art/${file}`, file.endsWith(".glb") ? await plainCrop(bytes) : bytes);
}

const list = staged.map(([file]) => `  ${JSON.stringify(file)}: require(${JSON.stringify(`../assets/farm/${file}`)}),`);
await writeFile(
  path.join(root, "apps/mobile/src/farmFiles.generated.ts"),
  `// Written by scripts/stage-mobile-art.mjs.\n/** Metro's number of every file, or what is in it if it is JSON. */\nexport const farmFiles: Record<string, unknown> = {\n${list.join("\n")}\n};\n`,
);
console.log(`Staged ${staged.length} files for the phone, ${Math.round(staged.reduce((sum, [, size]) => sum + size, 0) / 1000)} kB`);
