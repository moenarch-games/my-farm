# The models

What the Farm is drawn with and no other game uses is made here, from recipes, with [asset-tooling](https://github.com/moritzbrantner/asset-tooling) (its [guide](https://github.com/moritzbrantner/asset-tooling/blob/main/docs/kits-in-games.md) says how).

| Kit | What it is | Built by |
| --- | --- | --- |
| [`toy-farm`](toy-farm.md) | buildings, machines, animals, four Crops, goods, furniture, trees, cars and the icon sheet | `toy-farm.ts` |
| [`farm-art`](farm-art.md) | Wheat and Corn, the tilled soil and the harvest effects | `farm-art.ts` |

The finished files are committed in `../assets/kits/<name>`; `bun run stage:web` and `bun run stage:mobile` copy them to where the apps load them. Nobody needs Blender to build or play the game, and CI does not build kits.

The people are not here: other games use them too. `../assets/kits/toy-people.pin.json` names their build in [kit-characters](https://github.com/moenarch-games/kit-characters), `scripts/fetch-kits.sh` downloads it, and Renovate raises the pin.

## Changing a model

Check asset-tooling out beside this repository, run `bun install` there, and have Blender (`mise run setup:blender` there) and `ffmpeg`.

```sh
ASSET_TOOLING_BLENDER=<blender> bun kits/toy-farm.ts
ASSET_TOOLING_BLENDER=<blender> bun kits/farm-art.ts
```

That builds in `target/kits/<name>` and writes `assets/kits/<name>`. Commit the recipe and the models together, and no pictures of the models. `ASSET_TOOLING_BLENDER=<blender> bun test --timeout 120000 kits/test/<name>.test.ts` checks a kit; CI does not run it.
