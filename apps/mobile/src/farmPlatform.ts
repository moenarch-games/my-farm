import { Asset } from "expo-asset";
import { File } from "expo-file-system";
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { TextureLoader, SRGBColorSpace, type Mesh, type MeshStandardMaterial, type Texture } from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { setFarmPlatform, type FarmFile } from "@my-farm/game-scene/platform";
import { farmFiles } from "./farmFiles.generated";

// How the phone gets the Farm's files: scripts/stage-mobile-art.mjs unpacked them, and they are part of the app.

export const ICON_SHEET = "farm-kits/toy-farm/toy-farm.icons.png";
const PEOPLE_PICTURE = "farm-kits/toy-people/toy-people.picture.png";

export function bundled(file: FarmFile): unknown {
  const found = farmFiles[file];
  if (found === undefined) throw new Error(`${file} is not part of the app`);
  return found;
}

async function model(file: FarmFile): Promise<GLTF> {
  const asset = await Asset.fromModule(bundled(file) as number).downloadAsync();
  return new GLTFLoader().parseAsync(await new File(asset.localUri!).arrayBuffer(), "");
}

/** Fiber teaches three.js' loader to read pictures that Metro bundled. */
const picture = (file: FarmFile): Promise<Texture> => new TextureLoader().loadAsync(bundled(file) as string);

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    const listening = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => listening.remove();
  }, []);
  return reduced;
}

setFarmPlatform({
  model,
  async painted(files) {
    const [atlas, ...models] = await Promise.all([picture(PEOPLE_PICTURE), ...files.map(model)] as const);
    atlas.colorSpace = SRGBColorSpace;
    // The models' own pictures lie the other way up than three.js expects of a picture by itself.
    atlas.flipY = false;
    for (const { scene } of models as GLTF[]) {
      scene.traverse((node) => {
        if ((node as Mesh).isMesh) ((node as Mesh).material as MeshStandardMaterial).map = atlas;
      });
    }
    return models as GLTF[];
  },
  json: async <T>(file: FarmFile) => bundled(file) as T,
  picture,
  iconSheet: ICON_SHEET,
  useReducedMotion,
});
