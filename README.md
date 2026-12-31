# My Farm

See [the Decision Atlas](docs/decisions/atlas.md) for the single append-only Markdown record of owner-approved product choices and their GitHub issue references.

My Farm is a standalone local farming sim. In local development, a Rust server owns the farm state, persists it to SQLite, and exposes a small JSON API consumed by a browser client rendered with React Three Fiber.

GitHub Pages **currently** serves a restricted browser-local Rust/WASM subset that saves in localStorage. The [Atlas-approved current target](docs/decisions/atlas.md), tracked for implementation and acceptance by [#126](https://github.com/moenarch-games/my-farm/issues/126) and [#153](https://github.com/moenarch-games/my-farm/issues/153), is full *eligible single-player* parity, delivered incrementally as real Pages gameplay slices. Existing omissions are unfinished integration, not a permanently accepted demo-only product.

## Run

```sh
bun install
cargo run
bun run dev
```

Open `http://127.0.0.1:5176` on this machine, or `http://castle:5176` from another device on the same network.

The server listens on `http://0.0.0.0:8081` by default so it is reachable over the local network at `http://castle:8081`. Set `MY_FARM_HOST=127.0.0.1` to restrict it to this machine. It stores `my-farm.sqlite` in the project directory unless `MY_FARM_DATABASE_URL` is set.

## Artwork

The Farm is drawn with models from [`asset-tooling`](https://github.com/moritzbrantner/asset-tooling). It comes in two ways, both checked by hash before a build:

- **Kits** are downloaded. `scripts/pins/*.pin.json` name a version of a release and the files the app loads; `node scripts/stage-farm-kits.mjs` puts them into `apps/web/public/farm-kits`. `bun run dev:web` and the builds do this by themselves, and Renovate raises the pins.
  - [`toy-farm`](https://github.com/moritzbrantner/asset-tooling/blob/main/docs/toy-farm.md): buildings, machines, animals, crops, goods, furniture, trees, cars and the icon sheet.
  - [`toy-people`](https://github.com/moenarch-games/kit-characters/blob/main/kits/toy-people.md): Farm Residents with their movements and tools.
- **Wheat, Corn, the soil and the harvest effects** are built from the commit in `scripts/farm-art-source.json`. For a fresh checkout do this once **before** starting the app:

  ```sh
  bun run build:art
  bun run verify:art
  ```

`packages/game-scene` draws the Farm and the house for the web and the phone: `src/kit` moves the kits, `src/farm` and `src/house` say what the Farm's state looks like with them. Each app only tells it how to load files (`src/platform.ts`, called from `farmPlatform` in `apps/web/src/app` and `apps/mobile/src`). The models only show the Farm: timestamps, tasks and storage decide everything.

The phone's JavaScript engine has no WebAssembly and so cannot unpack the kits. `bun run stage:mobile` unpacks the same files at build time into `apps/mobile/assets/farm` (not committed) and lists them for Metro; `dev:mobile`, `mobile:android`, `mobile:ios` and `build:mobile:preview` run it first. It needs the Wheat, Corn and soil from above.

## Expo Mobile Client

The native mobile client lives in `apps/mobile`. It is an Expo development-build app that connects to the existing Rust server over the same gameplay WebSocket protocol as the web client.

```sh
bun install
bun run build:art   # once per checkout
cargo run
bun run dev:mobile
```

Use the in-app server URL field to point a simulator or device at the Rust server, such as `http://castle.local:8081` on the local network. Plain `http://` is accepted only for loopback, private (10/8, 172.16/12, 192.168/16), link-local (169.254/16) and `.local` hosts; any other host must use `https://`. Release builds keep this working through `apps/mobile/plugins/withLocalNetworkCleartext.cjs` (Android network security config, iOS `NSAllowsLocalNetworking`). This mobile slice includes the native connection flow, main menu, farm scene shell, HUD, diagnostics, and native screens for residents, market/shop, delivery orders, farmhouse actions, wiki, and settings.

For an Android emulator running on this machine, use `http://10.0.2.2:8081` as the Farm server URL. The local Android toolchain expects an AVD to exist before running the development build:

```sh
$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager list avd
$ANDROID_HOME/emulator/emulator -avd my_farm_pixel_api_35
bun run mobile:android
```

Mobile verification commands:

```sh
cd apps/mobile && bun run typecheck
curl -fsSL "https://get.maestro.mobile.dev" | bash
bun run test:mobile
bun run test:e2e:mobile
```

`bun run test:e2e:mobile` uses Maestro and expects a running Android emulator, the development build installed with app id `dev.moritzbrantner.myfarm`, and the Rust server listening on `0.0.0.0:8081`. iOS simulator validation requires macOS; from Linux, keep iOS coverage to EAS configuration and documented preview build commands.

## GitHub Pages Demo

Build the static Pages demo locally:

```sh
bun run build:pages
```

The Pages demo uses `VITE_MY_FARM_RUNTIME=wasm_demo`, compiles `crates/my_farm_wasm` with `wasm-pack`, and bundles the generated WASM through Vite. It supports fields, Wheat, Corn, the Farmhouse Oven, Bread, storage display, reset, and browser-local saves. It does **not yet** expose local-server features such as Tool Shed construction or the Farm Shop. These are remaining Pages integration gaps, not permanent product exclusions.

In the local full game, the Farm Shop is a buildable road-edge Structure. Farm Residents move sellable Shop Stock into and out of the shop through queued Resident Tasks, and Customer Visits can passively buy one unreserved stocked item for coins. Delivery Orders remain the coins-and-XP objective.

## Commands

```sh
cargo test --workspace
cargo run -p contract_codegen
cargo run -p contract_codegen -- --check
bun run build:web
bun run build:pages
bun run test:mobile
bun run test:e2e
bun run test:e2e:pages-demo
bun scripts/check-browser-runtime-ownership.ts
bun run validate
```

The browser suites keep their runtime ownership explicit: `test:e2e` uses the
HTTP/WebSocket server, while `test:e2e:pages-demo` runs browser-local WASM and its
seeded Wheat lifecycle fixtures. The ownership check verifies actual Playwright
discovery; executing both suites supplies the behavioral evidence.

## Architecture

- Lightweight CQRS/CQS is an application-boundary convention for player/business Commands and read-model Queries; it is not the simulation architecture.
- Time-driven farming simulation advances directly in the deterministic Rust core and does not travel through command/query dispatch.
- `my-farm` owns farming-specific rules and state. Generic deterministic simulation, navigation, catalog, scenario, and persistence primitives should converge on the matching `farm-game-engine` foundation crates when those crates are reproducibly consumable by CI.
- The legacy mini-engine is a compatibility adapter during that migration; new domain slices should be extracted incrementally rather than duplicating rules.
- Server, WASM Pages, web, and Expo are adapters around the same gameplay semantics.

## Design Constraints

- Local server authoritative.
- GitHub Pages currently runs a feature-limited browser-local WASM subset; full eligible single-player Pages parity is the current approved goal (Decision Atlas 1.1.1).
- Single local farm.
- No real-money purchases.
- No premium currency.
- Original terminology and own models, the same on the web and the phone.
