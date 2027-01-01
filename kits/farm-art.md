# Farm art

Wheat and Corn on their Field Plots, the tilled soil under every Crop, and the effects of a harvest. Everything else is the [toy farm](toy-farm.md).

```sh
ASSET_TOOLING_BLENDER=<blender> bun kits/farm-art.ts
```

The build takes less than a minute. It needs `ffmpeg` and no network.

| File | What |
| --- | --- |
| `wheat-early.glb`, `wheat-mature-straw.glb`, `corn-early.glb`, `corn-mature-straw.glb` | one plant; `packages/game-scene/src/farm/cropPresentation.ts` sets several on a Field Plot |
| `soil-tilled-shallow-color.png`, `-normal.png`, `-roughness.png` | the soil, tiling |
| `farm.harvest-pop.subtle.*`, `ui.reward-pulse.subtle.*` | an effect: a strip of pictures, one still picture for reduced motion, a sound, and a JSON file with their times |

The phone shows the Crops and the soil and has no harvest effects.

## Editing

- **The plants' shapes** are asset-tooling's [Wheat](https://github.com/moritzbrantner/asset-tooling/blob/main/examples/wheat/README.md) and [Corn](https://github.com/moritzbrantner/asset-tooling/blob/main/examples/corn/README.md) recipes with their presets. They are part of its public modules, so they stay there.
- **The leaves of a ripe plant** are `LEAVES` in [`farm-art.ts`](farm-art.ts).
- **The soil** is [`tilled-soil.ts`](tilled-soil.ts), with its numbers in `SOIL`. It is the recipe that asset-tooling had before its procedural materials, whose `ground.soil.tilled.shallow` is another soil with a normal map the other way up.
- **The effects** are presets of asset-tooling's [feedback kits](https://github.com/moritzbrantner/asset-tooling/blob/main/docs/feedback-kits.md).

## Source

Original scripted geometry, pictures and sounds; no third-party assets.
