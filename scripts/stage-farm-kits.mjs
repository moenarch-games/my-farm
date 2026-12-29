// Stages the asset-tooling kits the Farm draws with into apps/web/public/farm-kits/<release>.
// Every scripts/pins/*.pin.json is one kit: a numbered version's list of checksums (SHA256SUMS) by
// its own hash, and the files on that list the web app loads. Downloads are kept in .artifacts/ and
// any other bytes than the pinned ones fail the build, so a new version of a kit never changes the
// Farm silently: Renovate raises the pin, and the change is looked at in the game.
//
//   node scripts/stage-farm-kits.mjs
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pins = path.join(root, "scripts/pins");
const kits = path.join(root, "apps/web/public/farm-kits");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function download(release, url, expected) {
  const cached = path.join(root, ".artifacts/farm-kits", expected);
  if (existsSync(cached)) return readFile(cached);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${release}: GET ${url} returned HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error(`${release}: ${url} is not the pinned file (sha256 ${sha256(bytes)}, expected ${expected})`);
  await mkdir(path.dirname(cached), { recursive: true });
  await writeFile(cached, bytes);
  return bytes;
}

for (const name of (await readdir(pins)).filter((file) => file.endsWith(".pin.json")).sort()) {
  const text = await readFile(path.join(pins, name), "utf8");
  const pin = JSON.parse(text);
  const out = path.join(kits, pin.release);
  const stamp = path.join(out, ".pin-sha256");
  if (existsSync(stamp) && (await readFile(stamp, "utf8")) === sha256(text)) continue;

  const list = (await download(pin.release, pin.filesUrl, pin.filesSha256)).toString("utf8");
  const checksums = new Map(list.split("\n").filter(Boolean).map((line) => line.split(/\s+\*?/).slice(0, 2).reverse()));
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const sizes = await Promise.all(pin.files.map(async (file) => {
    const expected = checksums.get(file);
    if (!expected) throw new Error(`${pin.release}: ${file} is not on the pinned list`);
    const bytes = await download(pin.release, new URL(file, pin.filesUrl).href, expected);
    await writeFile(path.join(out, file), bytes);
    return bytes.length;
  }));
  await writeFile(stamp, sha256(text));
  console.log(`${pin.release}: staged ${sizes.length} files, ${Math.round(sizes.reduce((sum, size) => sum + size, 0) / 1000)} kB`);
}
