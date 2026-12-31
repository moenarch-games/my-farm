import { AnimationClip, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material, type Mesh, type Object3D, type SkinnedMesh, type Texture, type WebGLRenderer } from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { farmKitUrl, kitJson, kitLoader } from "./pieces";

// Farm Residents: two people of kit-characters' `toy-people` kit with its movements and tools.

const RELEASE = "toy-people";
const file = (name: string) => `toy-people.${name}`;

/** Which person of the kit a Resident is. */
const FIGURES = { woman: "farm-woman", man: "farm-man" } as const;
export type PersonVariant = keyof typeof FIGURES;

/** Movements put together from two of the kit's: the legs of one, the arms and back of the other. */
const MIXED = { Jog_Carry: ["Jog", "Carry"], Jog_Bucket: ["Jog", "Bucket_Walk"] } as const;

export type MoveFacts = { seconds: number; loop: boolean; /** Metres a second of its feet, at full size. */ speed: number };
export type Socket = { joint: string; offset: Matrix4 };

export type PeopleKit = {
  /** A new figure with a skeleton of its own. */
  person(variant: PersonVariant): Object3D;
  move(name: string): AnimationClip;
  facts(name: string): MoveFacts;
  socket(id: string): Socket;
  /** What people hold, about its grip, and the material it shares with them. */
  prop(name: string): { geometry: BufferGeometry; matrix: Matrix4; material: Material };
};

/** Hands every file the same decoded atlas; without it each would transcode its own copy. */
class SharedAtlas extends KTX2Loader {
  private atlas: Promise<Texture> | null = null;

  override load(url: string, onLoad: (texture: never) => void, _progress?: (event: ProgressEvent) => void, onError?: (error: unknown) => void) {
    this.atlas ??= new Promise<Texture>((resolve, reject) => super.load(url, resolve as never, undefined, reject));
    this.atlas.then((shared) => onLoad(shared as never)).catch((error: unknown) => onError?.(error));
  }
}

function withArms(name: string, legs: AnimationClip, arms: AnimationClip, figure: Object3D) {
  const upper = new Set<string>();
  figure.getObjectByName("spine_01")?.traverse((node) => upper.add(node.name));
  const isUpper = (track: string) => upper.has(track.slice(0, track.lastIndexOf(".")));
  const held = arms.tracks.filter((track) => isUpper(track.name)).map((track) => {
    const still = track.clone();
    const first = track.values.slice(0, track.getValueSize());
    still.times = new Float32Array([0, legs.duration]);
    still.values = new Float32Array([...first, ...first]);
    return still;
  });
  return new AnimationClip(name, legs.duration, [...legs.tracks.filter((track) => !isUpper(track.name)), ...held]);
}

type Catalogue = { clips: { name: string; seconds: number; loop: boolean; travel?: { metresPerSecond: number } }[] };
type Sockets = { sockets: { id: string; joint: string; translation: [number, number, number]; rotation: [number, number, number, number] }[] };

async function load(gl: WebGLRenderer): Promise<PeopleKit> {
  const atlas = new SharedAtlas().detectSupport(gl);
  const loader = kitLoader().setKTX2Loader(atlas);
  const glb = (name: string) => loader.loadAsync(farmKitUrl(RELEASE, file(`${name}.glb`)));
  try {
    const [woman, man, props, everyday, work, catalogue, sockets] = await Promise.all([
      glb(`person.${FIGURES.woman}.default`),
      glb(`person.${FIGURES.man}.default`),
      glb("props.lod1"),
      glb("clips.adult.everyday"),
      glb("clips.adult.work"),
      kitJson<Catalogue>(RELEASE, file("clips.adult.everyday.animation-catalogue.json")),
      kitJson<Sockets>(RELEASE, file("clips.adult.everyday.humanoid-sockets.json")),
    ]);
    const figures = { woman: woman.scene, man: man.scene };
    let shared: Material | null = null;
    for (const scene of [...Object.values(figures), props.scene]) {
      scene.updateMatrixWorld(true);
      scene.traverse((node) => {
        const mesh = node as SkinnedMesh;
        if (!mesh.isMesh) return;
        mesh.material = shared ??= mesh.material as Material;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
      });
    }
    const moves = new Map([...everyday.animations, ...work.animations].map((clip) => [clip.name, clip]));
    const facts = new Map(catalogue.clips.map((clip) => [clip.name, { seconds: clip.seconds, loop: clip.loop, speed: clip.travel?.metresPerSecond ?? 0 }]));
    for (const [name, [legs, arms]] of Object.entries(MIXED)) {
      moves.set(name, withArms(name, moves.get(legs)!, moves.get(arms)!, figures.woman));
      facts.set(name, facts.get(legs)!);
    }
    const places = new Map(sockets.sockets.map(({ id, joint, translation, rotation }) => [
      id,
      { joint, offset: new Matrix4().compose(new Vector3(...translation), new Quaternion(...rotation), new Vector3(1, 1, 1)) },
    ]));
    const found = <T>(from: ReadonlyMap<string, T>, name: string) => {
      const entry = from.get(name);
      if (!entry) throw new Error(`toy-people has no ${name}`);
      return entry;
    };
    return {
      person: (variant) => cloneSkinned(figures[variant]),
      move: (name) => found(moves, name),
      facts: (name) => found(facts, name),
      socket: (id) => found(places, id),
      prop(name) {
        const mesh = props.scene.getObjectByName(name) as Mesh | undefined;
        if (!mesh?.isMesh) throw new Error(`toy-people has no prop ${name}`);
        return { geometry: mesh.geometry, matrix: mesh.matrixWorld, material: mesh.material as Material };
      },
    };
  } finally {
    atlas.dispose();
  }
}

let people: Promise<PeopleKit> | null = null;
/** One download per page; the atlas' format depends on the graphics card, which every scene shares. */
export const loadPeople = (gl: WebGLRenderer) => (people ??= load(gl));
