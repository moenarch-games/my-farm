import type { ComponentType } from "react";
import type { Texture, WebGLRenderer } from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

// What a browser and a phone do differently. Everything else of the Farm's picture is the same code.

/** A file the Farm is drawn with, for example `farm-kits/toy-farm/toy-farm.pieces.glb`. */
export type FarmFile = `farm-kits/${string}` | `farm-art/${string}`;

export type FarmPlatform = {
  model(file: FarmFile): Promise<GLTF>;
  /** Models that all wear the one painted picture of the people's kit, already on their material. */
  painted(files: readonly FarmFile[], gl: WebGLRenderer): Promise<GLTF[]>;
  json<T>(file: FarmFile): Promise<T>;
  picture(file: FarmFile): Promise<Texture>;
  /** The sheet of icons, whose cells `farmIcons` knows. */
  iconSheet: FarmFile;
  /** Whether the player wants less motion. */
  useReducedMotion(): boolean;
  /** Writing in the Farm. A phone shows the whole Farm so small that nobody could read it. */
  Label?: ComponentType<{ text: string; maxWidth: number }>;
};

let platform: FarmPlatform | null = null;

/** Every app says once, before it draws anything, how it loads the Farm's files. */
export function setFarmPlatform(chosen: FarmPlatform) {
  platform = chosen;
}

export function farmPlatform(): FarmPlatform {
  if (!platform) throw new Error("setFarmPlatform has not been called");
  return platform;
}

/** True when the system or the player asks for less motion. */
export const usePrefersReducedMotion = () => farmPlatform().useReducedMotion();
