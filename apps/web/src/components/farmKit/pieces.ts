import {
  BufferGeometry,
  Float32BufferAttribute,
  MeshLambertMaterial,
  Vector3,
  type Mesh,
  type Object3D,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

// asset-tooling's `toy-farm` kit: every building, crop, good, tree and piece of furniture is a node
// of one of two files, on one untextured material whose colour lies in the vertices. The files are
// pinned in scripts/pins and staged by scripts/stage-farm-kits.mjs.

export type Point = [number, number, number];

/** What the kit says of a piece. All points are in the piece's own frame. */
export type PieceFacts = {
  bounds: { min: Point; max: Point };
  /** Up to where the piece reaches, for what floats above it. */
  top?: number;
  chimney?: Point;
  doors?: Point[];
  slots?: Point[];
  bins?: Point[];
  sails?: Point;
  /** Two corners (x, z) of where animals may walk. */
  ground?: [[number, number], [number, number]];
  nests?: Point[];
  brood?: Point;
  feeder?: Point;
  water?: Point;
  churns?: Point[];
  notes?: Point[];
  hooks?: Point[];
  wheels?: Point[];
  fire?: Point;
  shelf?: Point;
};

type Descriptor = {
  pieces: Record<string, PieceFacts>;
  icons: { file: string; edge: number; columns: number; rows: number; cells: Record<string, [number, number]> };
  animals: Record<string, { looks: Record<string, number> }>;
};

export type PieceKit = {
  geometry(name: string): BufferGeometry;
  facts(name: string): PieceFacts;
};

export const farmKitUrl = (release: string, file: string) =>
  `${import.meta.env.BASE_URL}farm-kits/${release}/${file}`;

/** Every piece and every animal is drawn with this one. */
export const farmMaterial = new MeshLambertMaterial({ vertexColors: true });

export const kitLoader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export async function kitJson<T>(release: string, file: string): Promise<T> {
  const response = await fetch(farmKitUrl(release, file));
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** A geometry in metres; the files pack positions into small numbers under a node's matrix. */
export function inMetres(mesh: Mesh, keep: readonly string[] = []): BufferGeometry {
  const { geometry: packed, matrixWorld } = mesh;
  const geometry = new BufferGeometry();
  geometry.setIndex(packed.index);
  const place = packed.getAttribute("position");
  const points = new Float32Array(place.count * 3);
  const normals = new Float32Array(place.count * 3);
  const colours = new Float32Array(place.count * 3);
  const point = new Vector3();
  const facing = packed.getAttribute("normal");
  const colour = packed.getAttribute("color");
  for (let index = 0; index < place.count; index += 1) {
    point.fromBufferAttribute(place, index).applyMatrix4(matrixWorld).toArray(points, index * 3);
    point.fromBufferAttribute(facing, index).normalize().toArray(normals, index * 3);
    for (let part = 0; part < 3; part += 1) colours[index * 3 + part] = colour.getComponent(index, part);
  }
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  for (const name of keep) geometry.setAttribute(name, packed.getAttribute(name));
  return geometry;
}

let descriptor: Promise<Descriptor> | null = null;
const facts = () => (descriptor ??= kitJson<Descriptor>("toy-farm", "toy-farm.descriptor.json"));

async function loadPieces(file: string): Promise<PieceKit> {
  const [model, { pieces }] = await Promise.all([
    kitLoader().loadAsync(farmKitUrl("toy-farm", file)),
    facts(),
  ]);
  model.scene.updateMatrixWorld(true);
  const shapes = new Map<string, BufferGeometry>();
  model.scene.traverse((node: Object3D) => {
    if ((node as Mesh).isMesh) shapes.set(node.name, inMetres(node as Mesh));
  });
  return {
    geometry(name) {
      const shape = shapes.get(name);
      if (!shape) throw new Error(`toy-farm has no piece ${name}`);
      return shape;
    },
    facts(name) {
      const found = pieces[name];
      if (!found) throw new Error(`toy-farm says nothing of ${name}`);
      return found;
    },
  };
}

// One download per page. A failure is kept as well: React asks again on every try, and only the
// same failed promise lets it give up and show the plain Farm.
let farmPieces: Promise<PieceKit> | null = null;
let homePieces: Promise<PieceKit> | null = null;
export const loadFarmPieces = () => (farmPieces ??= loadPieces("toy-farm.pieces.glb"));
export const loadHomePieces = () => (homePieces ??= loadPieces("toy-farm.home.glb"));
