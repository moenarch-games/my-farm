// Copies the Farm's own kits (kits/README.md) from assets/kits to apps/web/public/farm-kits/<name>, where the web app loads
// them. The people are shared with other games: scripts/fetch-kits.sh puts them beside these, as
// assets/kits/toy-people.pin.json says. `bun run stage:web` does both.
import { cp, readdir, rm } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const own = path.join(root, "assets/kits");
const served = path.join(root, "apps/web/public/farm-kits");

for (const entry of await readdir(own, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  await rm(path.join(served, entry.name), { recursive: true, force: true });
  await cp(path.join(own, entry.name), path.join(served, entry.name), {
    recursive: true,
    filter: (file) => path.basename(file) !== "lineage.json",
  });
}
