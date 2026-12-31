import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const configDir = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? "/",
  define: {
    __MY_FARM_VERSION__: JSON.stringify(process.env.npm_package_version ?? "0.1.0"),
    __MY_FARM_COMMIT__: JSON.stringify(buildCommit()),
  },
  plugins: [react(), staticWikiRouteEntrypoints()],
  // The shared scene must draw with the very same React and three.js as the app.
  resolve: { dedupe: ["react", "react-dom", "three", "@react-three/fiber"] },
  server: {
    allowedHosts: ["castle", "castle.local", "castle.fritz.box"],
    host: "0.0.0.0",
    port: 5176,
  },
  preview: {
    allowedHosts: ["castle", "castle.local", "castle.fritz.box"],
    host: "0.0.0.0",
    port: 4174,
  },
});

/** Commit identity for diagnostics evidence: CI's SHA, else the local checkout, else "unknown". */
function buildCommit() {
  if (process.env.GITHUB_SHA) {
    return process.env.GITHUB_SHA.slice(0, 12);
  }
  try {
    return execSync("git rev-parse --short=12 HEAD", { cwd: configDir, stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
}

function staticWikiRouteEntrypoints() {
  return {
    name: "static-wiki-route-entrypoints",
    closeBundle() {
      const distRoot = resolve(configDir, "dist");
      const indexHtml = resolve(distRoot, "index.html");
      if (!existsSync(indexHtml)) {
        return;
      }

      const wikiRoutes = ["wiki", ...wikiScenarioRouteFolders().map((route) => `wiki/${route}`)];
      for (const route of wikiRoutes) {
        const routeIndex = resolve(distRoot, route, "index.html");
        mkdirSync(dirname(routeIndex), { recursive: true });
        copyFileSync(indexHtml, routeIndex);
      }
    },
  };
}

function wikiScenarioRouteFolders() {
  const wikiPagesDir = resolve(configDir, "src/pages/wiki");
  return readdirSync(wikiPagesDir)
    .filter((fileName) => /^scenario-\d+\.ts$/.test(fileName))
    .map((fileName) => fileName.replace(/\.ts$/, ""))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
