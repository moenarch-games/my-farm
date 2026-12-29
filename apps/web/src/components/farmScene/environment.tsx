import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useSimpleGraphics } from "../../app/graphics";
import { FARM_GRID_SIZE } from "@my-farm/game-model/selectors";
import { chanceOf, type Animal, type AnimalMind, type Intent } from "../farmKit/animals";
import { LiveAnimal } from "../farmKit/LiveAnimal";
import { Copies, Piece, useFarmPieces, WithKit, type Spot } from "../farmKit/Piece";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

// What lies round the Farm: meadows, trees, the fence, the way in and the road with its traffic.
// None of it is part of the Farm's rules, and nothing of it stands on a tile.

const HALF = FARM_GRID_SIZE / 2;
/** The road's middle: just outside the last row of tiles. */
export const ROAD_Z = HALF + 1.05;
const ROAD_FROM = -44;
const ROAD_TO = 44;
const LAWN_LIGHT = new THREE.Color("#93cf63");
const LAWN_DARK = new THREE.Color("#8ac75b");
const MEADOW = "#84bf57";

/** The Farm's lawn: one mesh, mown tile by tile, so that the grid shows without lines. */
export function Lawn() {
  const geometry = useMemo(() => {
    const points: number[] = [];
    const colours: number[] = [];
    const index: number[] = [];
    for (let x = 0; x < FARM_GRID_SIZE; x += 1) {
      for (let z = 0; z < FARM_GRID_SIZE; z += 1) {
        const at = points.length / 3;
        const colour = (x + z) % 2 ? LAWN_LIGHT : LAWN_DARK;
        for (const [dx, dz] of [[0, 0], [0, 1], [1, 1], [1, 0]] as const) {
          points.push(x - HALF + dx, 0, z - HALF + dz);
          colours.push(colour.r, colour.g, colour.b);
        }
        index.push(at, at + 1, at + 2, at, at + 2, at + 3);
      }
    }
    const lawn = new THREE.BufferGeometry();
    lawn.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    lawn.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
    lawn.setIndex(index);
    lawn.computeVertexNormals();
    return lawn;
  }, []);
  return (
    <mesh receiveShadow geometry={geometry}>
      <meshLambertMaterial vertexColors />
    </mesh>
  );
}

export function FarmSurroundings() {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]}>
        <planeGeometry args={[260, 260]} />
        <meshLambertMaterial color={MEADOW} />
      </mesh>
      <Patches />
      <WithKit fallback={<PlainRoad />}>
        <Road />
        <Wayside />
      </WithKit>
      <Html position={[-4, 0.24, ROAD_Z]} center zIndexRange={[20, 0]} wrapperClass="farm-scene-marker-wrapper">
        <div className="farm-scene-marker" data-testid="farm-scene-road" aria-label="Farm road" />
      </Html>
      <Html position={[0, 0.24, 5.12]} center zIndexRange={[20, 0]} wrapperClass="farm-scene-marker-wrapper">
        <div className="farm-scene-marker" data-testid="farm-scene-dirt-path" aria-label="Dirt path to Farmhouse" />
      </Html>
      <Html position={[-5, 0.54, ROAD_Z]} center zIndexRange={[25, 0]} wrapperClass="farm-scene-marker-wrapper">
        <div className="farm-scene-marker" data-testid="farm-scene-car" aria-label="Moving car on farm road" />
      </Html>
    </group>
  );
}

// ---------------------------------------------------------------- the road

function PlainRoad() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, ROAD_Z]}>
      <planeGeometry args={[ROAD_TO - ROAD_FROM, 1.5]} />
      <meshLambertMaterial color="#6b747c" />
    </mesh>
  );
}

const TRAFFIC = [
  { car: "car-red", lane: 1, at: 0.42, speed: 2.1 },
  { car: "car-pickup", lane: -1, at: 0.56, speed: 1.7 },
  { car: "car-van", lane: 1, at: 0.9, speed: 2.1 },
  { car: "car-yellow", lane: -1, at: 0.08, speed: 1.7 },
] as const;

function Road() {
  const segments = useMemo(() => Array.from({ length: (ROAD_TO - ROAD_FROM) / 4 }, (_, index): Spot => [ROAD_FROM + 2 + index * 4, ROAD_Z]), []);
  const steps = useMemo(() => Array.from({ length: 8 }, (_, index): Spot => [0, 1.62 + index, index % 2 ? Math.PI : 0, 1, 0.004]), []);
  return (
    <>
      <Copies name="road" spots={segments} shadow={false} />
      <Copies name="path" spots={steps} shadow={false} />
      {TRAFFIC.map((entry) => <PassingCar key={entry.car} {...entry} />)}
    </>
  );
}

/** A car that looks along +X, with wheels that turn by the way it goes. */
export function Car({ car, distance }: { car: string; distance: React.RefObject<number> }) {
  const { wheels } = useFarmPieces().facts(car);
  const turning = useRef<Array<THREE.Group | null>>([]);
  useFrame(() => {
    for (const wheel of turning.current) if (wheel) wheel.rotation.z = -distance.current / 0.115;
  });
  return (
    <>
      <Piece name={car} />
      {wheels!.map((at, index) => (
        <group key={index} position={at} ref={(wheel) => { turning.current[index] = wheel; }}>
          <Piece name="car-wheel" rotation={[0, at[2] > 0 ? 0 : Math.PI, 0]} />
        </group>
      ))}
    </>
  );
}

function PassingCar({ car, lane, at, speed }: (typeof TRAFFIC)[number]) {
  const root = useRef<THREE.Group>(null);
  const distance = useRef(0);
  const reducedMotion = usePrefersReducedMotion();
  const long = ROAD_TO - ROAD_FROM;
  const start = at * long;
  useFrame(({ clock }) => {
    if (!root.current) return;
    const gone = start + (reducedMotion ? 0 : clock.elapsedTime * speed);
    distance.current = gone;
    root.current.position.x = lane > 0 ? ROAD_FROM + (gone % long) : ROAD_TO - (gone % long);
  });
  return (
    <group ref={root} position={[ROAD_FROM + start, 0.01, ROAD_Z + lane * 0.36]} rotation={[0, lane > 0 ? 0 : Math.PI, 0]}>
      <Car car={car} distance={distance} />
    </group>
  );
}

// ---------------------------------------------------------------- the countryside

/** Fields and meadows further out, in long strips as farmers plough them. */
function Patches() {
  const patches = [
    [-22, -4, 9, 14, "#c9a35f"], [-22, 17.6, 9, 11, "#a5d36d"], [-4, -21, 14, 9, "#e2c25e"], [13, -21, 13, 9, "#79b650"], [-22, -21, 10, 9, "#94cc62"],
    [24, -6, 11, 16, "#9ed06a"], [24, 16.6, 11, 9, "#d0a964"], [-8, 25, 18, 10, "#9ed06a"], [15, 26, 16, 11, "#e2c25e"], [-30, 26, 14, 12, "#79b650"], [40, 4, 12, 20, "#e2c25e"], [2, -35, 30, 10, "#a5d36d"], [-38, 2, 12, 18, "#a5d36d"],
  ] as const;
  return (
    <>
      {patches.map(([x, z, wide, deep, colour]) => (
        <group key={`${x},${z}`} position={[x, 0, z]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
            <planeGeometry args={[wide, deep]} />
            <meshLambertMaterial color={colour} />
          </mesh>
          {colour === "#c9a35f" || colour === "#e2c25e" || colour === "#d0a964"
            ? Array.from({ length: Math.floor(wide) }, (_, index) => (
                <mesh key={index} rotation={[-Math.PI / 2, 0, 0]} position={[index - wide / 2 + 0.75, -0.012, 0]}>
                  <planeGeometry args={[0.42, deep - 0.7]} />
                  <meshLambertMaterial color={colour === "#e2c25e" ? "#efd377" : "#b98f4d"} />
                </mesh>
              ))
            : null}
        </group>
      ))}
    </>
  );
}

type Growth = { name: string; count: number; size: [number, number]; far?: boolean };
const GROWTH: readonly Growth[] = [
  { name: "tree-round", count: 26, size: [0.95, 1.4] },
  { name: "tree-apple", count: 11, size: [0.95, 1.2] },
  { name: "tree-poplar", count: 14, size: [1, 1.35], far: true },
  { name: "tree-pine", count: 20, size: [1, 1.5], far: true },
  { name: "bush", count: 26, size: [0.9, 1.5] },
  { name: "bush-roses", count: 10, size: [0.9, 1.3] },
  { name: "flowers-daisy", count: 20, size: [1, 1.5] },
  { name: "flowers-tulip", count: 16, size: [1, 1.5] },
  { name: "grass-tuft", count: 70, size: [1.1, 1.9] },
  { name: "rocks", count: 14, size: [0.8, 1.5] },
  { name: "hay-roll", count: 9, size: [1, 1.15] },
];
const POND = [-12.6, 4.4] as const;
/** Where the neighbours' cows graze. */
const NEIGHBOURS = [-13.6, -5.2] as const;

/** Whether a tree of that size may stand there: never on the Farm, the road, the pond, the neighbours' meadow, or before the Farm. */
function free(x: number, z: number, tall: boolean) {
  if (Math.abs(x) < HALF + 0.9 && Math.abs(z) < HALF + 0.9) return false;
  if (Math.abs(z - ROAD_Z) < (tall ? 1.9 : 1.15)) return false;
  if (Math.hypot(x - POND[0], z - POND[1]) < 2.4) return false;
  if (Math.abs(x - NEIGHBOURS[0]) < 3.2 && Math.abs(z - NEIGHBOURS[1]) < 3.4) return false;
  // The camera looks from +X +Z: what is tall must not stand between it and the Farm.
  const before = (x > HALF && z > -HALF - 3 && x < HALF + 5) || (z > HALF && x > -HALF - 3 && z < HALF + 6.5);
  return !(tall && before);
}

function scatter({ name, count, size, far = false }: Growth): Spot[] {
  const chance = chanceOf(name);
  const tall = name.startsWith("tree");
  const spots: Spot[] = [];
  for (let tries = 0; spots.length < count && tries < count * 30; tries += 1) {
    const angle = chance() * Math.PI * 2;
    const reach = HALF + (far ? 5 : 1) + chance() ** 1.5 * (far ? 26 : 24);
    // Round a square, not a circle.
    const edge = reach / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
    const x = Math.cos(angle) * edge;
    const z = Math.sin(angle) * edge;
    if (!free(x, z, tall || name === "hay-roll")) continue;
    if (tall && spots.some(([a, b]) => Math.hypot(a - x, b - z) < 1.7)) continue;
    spots.push([x, z, chance() * Math.PI * 2, size[0] + (size[1] - size[0]) * chance()]);
  }
  return spots;
}

function Wayside() {
  const simple = useSimpleGraphics();
  const fence = useMemo(() => {
    const spots: Spot[] = [];
    for (let at = -HALF + 1; at < HALF; at += 2) {
      spots.push([at, -HALF - 0.35], [-HALF - 0.35, at, Math.PI / 2], [HALF + 0.35, at, Math.PI / 2]);
    }
    return spots;
  }, []);
  const neighbours = useMemo((): Spot[] => {
    const [x, z] = NEIGHBOURS;
    return [-2, 0, 2].flatMap((step): Spot[] => [[x + step, z - 3], [x + step, z + 3], [x - 3, z + step, Math.PI / 2], [x + 3, z + step, Math.PI / 2]]);
  }, []);
  return (
    <>
      <Copies name="rail-fence" spots={fence} />
      <Copies name="rail-fence" spots={neighbours} />
      <Piece name="farm-gate" position={[0, 0, HALF + 0.12]} />
      <Piece name="pond" position={[POND[0], 0, POND[1]]} rotation={[0, 0.5, 0]} scale={1.15} />
      <Piece name="scarecrow" position={[-19.5, 0, -3]} rotation={[0, 0.8, 0]} scale={1.3} />
      <Piece name="sunflowers" position={[2.2, 0, HALF + 0.12]} />
      <Piece name="sunflowers" position={[-9.9, 0, 7.4]} rotation={[0, 0.4, 0]} />
      <Piece name="well" position={[-10.8, 0, -0.6]} rotation={[0, 0.6, 0]} scale={1.1} />
      {GROWTH.filter((growth) => !simple || growth.name.startsWith("tree")).map((growth) => <Growing key={growth.name} growth={growth} />)}
    </>
  );
}

const blob = new THREE.CircleGeometry(0.62, 18).rotateX(-Math.PI / 2);
const shade = new THREE.MeshBasicMaterial({ color: "#2c5a24", transparent: true, opacity: 0.22, depthWrite: false });

function Growing({ growth }: { growth: Growth }) {
  const spots = useMemo(() => scatter(growth), [growth]);
  // Only what is large and near the Farm throws a real shadow.
  const [near, far] = useMemo(() => {
    const large = growth.name.startsWith("tree") || growth.name.startsWith("bush");
    const close = ([x, z]: Spot) => large && Math.abs(x) < 15 && Math.abs(z) < 15;
    return [spots.filter(close), spots.filter((spot) => !close(spot))];
  }, [growth.name, spots]);
  // The sun's shadows end not far from the Farm; a soft one of their own keeps far trees on the ground.
  const shadows = useMemo(() => {
    if (!growth.name.startsWith("tree")) return null;
    const mesh = new THREE.InstancedMesh(blob, shade, spots.length);
    const matrix = new THREE.Matrix4();
    spots.forEach(([x, z, , size = 1], index) => mesh.setMatrixAt(index, matrix.makeScale(size, 1, size).setPosition(x - 0.15, 0.006, z - 0.12)));
    mesh.raycast = () => undefined;
    return mesh;
  }, [growth.name, spots]);
  return (
    <>
      {near.length ? <Copies name={growth.name} spots={near} /> : null}
      {far.length ? <Copies name={growth.name} spots={far} shadow={false} /> : null}
      {shadows ? <primitive object={shadows} /> : null}
    </>
  );
}

// ---------------------------------------------------------------- animals that belong to nobody's production

/** The house's dog and cat, and the neighbours' cows. They come after everything else is there. */
export function CountryLife({ isFree, residents }: { isFree: (x: number, z: number) => boolean; residents: readonly { x: number; z: number; resting: boolean }[] }) {
  const [awake, setAwake] = useState(false);
  const waited = useRef(0);
  useFrame((_, delta) => {
    if (awake) return;
    waited.current += delta;
    if (waited.current > 1.5) setAwake(true);
  });
  const [x, z] = NEIGHBOURS;
  const grazing = (side: number): AnimalMind => (cow) =>
    cow.pick<() => Intent>([
      () => ({ to: [x + side * 1.3 + cow.random(-0.9, 0.9), z + cow.random(-2.1, 2.1)], clips: ["Eat"], times: 3 }),
      () => ({ to: [x + side * 1.3 + cow.random(-0.9, 0.9), z + cow.random(-2.1, 2.1)], clips: ["Eat", "LookAround", "Eat"] }),
      () => ({ clips: ["LieDown", "Rest", "Rest", "Rest", "GetUp"] }),
    ])();
  const open = (animal: Animal, reach: number): [number, number] | undefined => {
    for (let tries = 0; tries < 12; tries += 1) {
      const to: [number, number] = [animal.x + animal.random(-reach, reach), animal.z + animal.random(-reach, reach)];
      // Not through a building or a bed of carrots.
      if (Math.hypot(to[0], to[1] - 1) < 6 && Array.from({ length: 9 }, (_, step) => step / 8).every((t) => isFree(animal.x + (to[0] - animal.x) * t, animal.z + (to[1] - animal.z) * t))) return to;
    }
    return undefined;
  };
  const dog: AnimalMind = (animal) => {
    const friend = residents.find((resident) => resident.resting && Math.hypot(resident.x - animal.x, resident.z - animal.z) < 4);
    if (friend && animal.random() < 0.5) {
      const long = Math.hypot(animal.x - friend.x, animal.z - friend.z) || 1;
      const to: [number, number] = [friend.x + ((animal.x - friend.x) / long) * 0.5, friend.z + ((animal.z - friend.z) / long) * 0.5];
      return { to, face: [friend.x, friend.z], hurry: true, clips: animal.pick([["SitDown", "Sit", "SitUp"], ["Petted", "Idle"], ["PlayBow", "Call"]]) };
    }
    return animal.pick<() => Intent>([
      () => ({ to: open(animal, 3), clips: ["Sniff", "LookAround"] }),
      () => ({ to: open(animal, 4), hurry: true, clips: ["Sniff"] }),
      () => ({ clips: ["SitDown", "Sit", "Scratch", "SitUp"] }),
      () => ({ clips: ["LieDown", "Rest", "GetUp"] }),
    ])();
  };
  const cat: AnimalMind = (animal) =>
    animal.pick<() => Intent>([
      () => ({ to: open(animal, 2), clips: ["LookAround", "Idle"] }),
      () => ({ clips: ["SitDown", "Sit", "Groom", "Sit", "SitUp"] }),
      () => ({ clips: ["LieDown", "Rest", "FallAsleep", "Sleep", "Sleep", "WakeUp", "GetUp"] }),
    ])();
  if (!awake) return null;
  return (
    <WithKit>
      <LiveAnimal name="dog" look="collie" size={0.72} at={[1.4, 2.2, 0.6]} mind={dog} />
      <LiveAnimal name="cat" look="tabby" size={0.75} at={[-1.55, 1.5, 0.9]} mind={cat} />
      <LiveAnimal name="cow" look="brown" size={0.5} at={[x - 1.4, z + 0.6, 0.7]} mind={grazing(-1)} />
      <LiveAnimal name="cow" look="pied" size={0.5} at={[x + 1.3, z - 0.8, 2.2]} mind={grazing(1)} />
    </WithKit>
  );
}
