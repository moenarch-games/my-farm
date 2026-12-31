import { Text } from "@react-three/drei";
import type { Texture } from "three";
import { TextureLoader } from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { setFarmPlatform, type FarmFile } from "@my-farm/game-scene/platform";
import { usePrefersReducedMotion } from "../components/farmScene/usePrefersReducedMotion";
import { ICON_SHEET } from "../components/iconStyle";

// How a browser gets the Farm's files: the packed kits as they are, from beside the page.

const url = (file: FarmFile) => `${import.meta.env.BASE_URL}${file}`;
const loader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** Hands every file the same decoded atlas; without it each would transcode its own copy. */
class SharedAtlas extends KTX2Loader {
  private atlas: Promise<Texture> | null = null;

  override load(address: string, onLoad: (texture: never) => void, _progress?: (event: ProgressEvent) => void, onError?: (error: unknown) => void) {
    this.atlas ??= new Promise<Texture>((resolve, reject) => super.load(address, resolve as never, undefined, reject));
    this.atlas.then((shared) => onLoad(shared as never)).catch((error: unknown) => onError?.(error));
  }
}

setFarmPlatform({
  model: (file) => loader().loadAsync(url(file)),
  async painted(files, gl) {
    const atlas = new SharedAtlas().detectSupport(gl);
    const painter = loader().setKTX2Loader(atlas);
    try {
      return await Promise.all(files.map((file) => painter.loadAsync(url(file))));
    } finally {
      atlas.dispose();
    }
  },
  async json<T>(file: FarmFile) {
    const response = await fetch(url(file));
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return (await response.json()) as T;
  },
  picture: (file) => new TextureLoader().loadAsync(url(file)),
  iconSheet: ICON_SHEET,
  useReducedMotion: usePrefersReducedMotion,
  Label: ({ text, maxWidth }) => (
    <Text color="#20312b" anchorX="center" anchorY="middle" fontSize={0.18} maxWidth={maxWidth} outlineColor="#fff7d0" outlineWidth={0.025}>
      {text}
    </Text>
  ),
});
