import { Billboard } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { AnimalShelterState, ToolKind } from "@my-farm/contracts";
import type { StructureFootprint } from "@my-farm/game-model/selectors";
import type { StructureProductionStatus } from "@my-farm/game-model/structureStatus";
import { colorForItem } from "../../assets/sprites";
import { farmIcon } from "../farmIcons";
import type { Animal, AnimalMind, Intent } from "../farmKit/animals";
import { LiveAnimal } from "../farmKit/LiveAnimal";
import { Bubble } from "../farmKit/icons";
import { Piece, useFarmPieces, WithKit } from "../farmKit/Piece";
import type { PieceFacts, Point } from "../farmKit/pieces";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

type AnimalSlot = AnimalShelterState["animals"][number];

export type StructureAssetKind =
  | "farm_house"
  | "silo"
  | "barn"
  | "feed_mill"
  | "chicken_coop"
  | "cow_pasture"
  | "delivery_board"
  | "tool_shed"
  | "farm_shop";

/** What a structure shows besides its production: all of it is read from the Farm. */
export type StructureDetails = {
  /** Storage upgrades bought, 0 to 3. */
  tier?: number;
  /** Goods that stand about, in the order of the piece's places for them. */
  goods?: readonly string[];
  animals?: readonly AnimalSlot[];
  /** What the animals here eat and give. */
  feedItemId?: string;
  productItemId?: string;
  orders?: number;
  tools?: readonly ToolKind[];
  /** A Resident at work here, in tiles from the middle of the footprint, and the animal it tends. */
  visitor?: { at: [number, number]; animalId: string | null } | null;
};

type StructureProps = {
  kind: StructureAssetKind;
  footprint: StructureFootprint;
  status: StructureProductionStatus;
  details: StructureDetails;
};

const TOPS: Record<StructureAssetKind, number> = {
  farm_house: 2.3, silo: 2.85, barn: 1.6, feed_mill: 1.6, chicken_coop: 1.3, cow_pasture: 1.3, delivery_board: 1.25, tool_shed: 1.2, farm_shop: 1.5,
};
/** How high something may float over a structure. */
export const structureTop = (kind: StructureAssetKind, tier = 0) => TOPS[kind] + (kind === "barn" && tier >= 3 ? 0.75 : 0);

export function StructureModel({ kind, footprint, status, details }: StructureProps) {
  return (
    <WithKit fallback={<PlainStructure kind={kind} footprint={footprint} />}>
      <Structure kind={kind} footprint={footprint} status={status} details={details} />
      <Production kind={kind} footprint={footprint} status={status} />
    </WithKit>
  );
}

function Structure({ kind, status, details }: StructureProps) {
  switch (kind) {
    case "farm_house":
      return <Farmhouse status={status} />;
    case "silo":
      return <Silo details={details} />;
    case "barn":
      return <Barn details={details} />;
    case "feed_mill":
      return <FeedMill status={status} />;
    case "chicken_coop":
      return <Coop details={details} />;
    case "cow_pasture":
      return <Pasture details={details} />;
    case "delivery_board":
      return <DeliveryBoard orders={details.orders ?? 0} />;
    case "tool_shed":
      return <ToolShed tools={details.tools ?? []} />;
    case "farm_shop":
      return <FarmShop goods={details.goods ?? []} />;
  }
}

/** While the kit is on its way, or if it never comes: a block of the structure's size and colour. */
function PlainStructure({ kind, footprint }: { kind: StructureAssetKind; footprint: StructureFootprint }) {
  const colour = kind === "silo" ? "#e8dfc8" : kind === "chicken_coop" ? "#f0c64a" : kind === "cow_pasture" ? "#8fc45c" : kind === "tool_shed" ? "#43978a" : "#c8433a";
  const low = kind === "cow_pasture" || kind === "chicken_coop";
  const height = low ? 0.3 : 0.8;
  return (
    <mesh castShadow receiveShadow position={[0, height / 2, 0]}>
      <boxGeometry args={[footprint.width - 0.3, height, footprint.height - 0.3]} />
      <meshStandardMaterial color={colour} roughness={0.85} />
    </mesh>
  );
}

// ---------------------------------------------------------------- buildings

function Farmhouse({ status }: { status: StructureProductionStatus }) {
  const kit = useFarmPieces();
  const chimney = kit.facts("farmhouse").chimney!;
  return (
    <>
      <Piece name="farmhouse" />
      {status.type === "producing" ? <Smoke at={chimney} /> : null}
    </>
  );
}

function Goods({ slots, goods, size = 1 }: { slots: readonly Point[]; goods: readonly string[]; size?: number }) {
  return (
    <>
      {goods.slice(0, slots.length).map((item, index) => (
        <group key={`${item}-${index}`} position={slots[index]} rotation={[0, (index * 0.7) % 1 - 0.4, 0]} scale={size}>
          <Piece name="crate" />
          <Piece name={`item-${item}`} position={[-0.05, 0.03, 0]} scale={0.95} />
        </group>
      ))}
    </>
  );
}

function Silo({ details }: { details: StructureDetails }) {
  const { bins, slots } = useFarmPieces().facts("silo");
  return (
    <>
      <Piece name="silo" />
      {bins!.slice(0, details.tier ?? 0).map((at, index) => <Piece key={index} name="silo-bin" position={at} />)}
      <Goods slots={slots!} goods={details.goods ?? []} />
    </>
  );
}

function Barn({ details }: { details: StructureDetails }) {
  const kit = useFarmPieces();
  const name = `barn-${Math.min(3, details.tier ?? 0)}`;
  const { doors, slots } = kit.facts(name);
  const leaves = useRef<Array<THREE.Mesh | null>>([]);
  const reducedMotion = usePrefersReducedMotion();
  const open = details.visitor ? 1.9 : 0.35;
  useFrame((_, delta) => {
    leaves.current.forEach((leaf, side) => {
      if (!leaf) return;
      const wanted = side === 0 ? -open : open;
      leaf.rotation.y += (wanted - leaf.rotation.y) * (reducedMotion ? 1 : 1 - Math.exp(-5 * Math.min(delta, 0.1)));
    });
  });
  return (
    <>
      <Piece name={name} />
      {doors!.map((at, side) => (
        <Piece key={side} name="barn-door" ref={(leaf: THREE.Mesh | null) => { leaves.current[side] = leaf; }} position={at} scale={[side === 0 ? 1 : -1, 1, 1]} />
      ))}
      <Goods slots={slots!} goods={details.goods ?? []} />
    </>
  );
}

function FeedMill({ status }: { status: StructureProductionStatus }) {
  const { sails, slots, spout } = useFarmPieces().facts("feed-mill") as PieceFacts & { spout: Point };
  const wheel = useRef<THREE.Mesh>(null);
  const tower = useRef<THREE.Group>(null);
  const pace = useRef(0);
  const reducedMotion = usePrefersReducedMotion();
  const working = status.type === "producing" || status.type === "pending";
  useFrame(({ clock }, delta) => {
    if (reducedMotion) return;
    const seconds = Math.min(delta, 0.1);
    pace.current += ((working ? 2.6 : 0) - pace.current) * (1 - Math.exp(-1.2 * seconds));
    if (wheel.current) wheel.current.rotation.z -= pace.current * seconds;
    // It shakes a little while it grinds.
    if (tower.current) tower.current.rotation.z = Math.sin(clock.elapsedTime * 31) * 0.0016 * pace.current;
  });
  const sack = status.type === "ready" ? status.outputItemId : null;
  return (
    <>
      <group ref={tower}>
        <Piece name="feed-mill" />
        <Piece ref={wheel} name="feed-mill-sails" position={sails!} />
      </group>
      {working ? <Smoke at={[spout[0], spout[1], spout[2]]} small /> : null}
      {sack ? slots!.map((at, index) => <Piece key={index} name={`item-${sack}`} position={at} scale={1.15} rotation={[0, 0.5 - index * 0.4, 0]} />) : null}
    </>
  );
}

function DeliveryBoard({ orders }: { orders: number }) {
  const { notes } = useFarmPieces().facts("delivery-board");
  return (
    <>
      <Piece name="delivery-board" />
      {notes!.slice(0, orders).map((at, index) => <Piece key={index} name="note" position={at} rotation={[0, 0, 0.09 - index * 0.08]} />)}
    </>
  );
}

function ToolShed({ tools }: { tools: readonly ToolKind[] }) {
  const { hooks } = useFarmPieces().facts("tool-shed");
  // What hangs: the long hoe leans on the wall instead.
  const hanging = tools.filter((tool) => tool !== "hoe" && tool !== "mixing_bowl").slice(0, hooks!.length);
  return (
    <>
      <Piece name="tool-shed" />
      {tools.includes("hoe") ? <Piece name="tool-hoe" position={[0.47, 0.35, 0.18]} rotation={[-0.16, 0.5, 0.12]} /> : null}
      {hanging.map((tool, index) => {
        const [x, y, z] = hooks![index]!;
        const pail = tool === "feed_bucket" || tool === "collection_pail";
        return <Piece key={tool} name={`tool-${tool}`} position={[x, y - (pail ? 0.22 : 0.12), z + (pail ? 0.05 : 0)]} scale={pail ? 0.75 : 0.9} />;
      })}
    </>
  );
}

function FarmShop({ goods }: { goods: readonly string[] }) {
  const { slots } = useFarmPieces().facts("farm-shop");
  return (
    <>
      <Piece name="farm-shop" />
      {goods.slice(0, slots!.length).map((item, index) => {
        const [x, y, z] = slots![index]!;
        return (
          <group key={`${item}-${index}`} position={[x, y, z]}>
            <Piece name="crate" scale={[1.35, 1, 1.1]} />
            {[-0.09, 0.09].map((dx) => <Piece key={dx} name={`item-${item}`} position={[dx, 0.035, 0]} scale={0.85} rotation={[0, dx * 5, 0]} />)}
          </group>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- animals at home

const HEN_LOOKS = ["white", "brown", "grey"] as const;
const COW_LOOKS = ["pied", "ginger", "brown"] as const;
const HEN_SIZE = 0.82;
const CHICK_SIZE = 1.5;
const COW_SIZE = 0.44;
const CALF_SIZE = 0.38;

/** A place inside a yard, away from its edge. */
function somewhere(animal: Animal, [[x0, z0], [x1, z1]]: NonNullable<PieceFacts["ground"]>, share: readonly [number, number] = [0, 1]): [number, number] {
  return [x0 + (x1 - x0) * animal.random(...share), animal.random(z0, z1)];
}

function bubbleFor(slot: AnimalSlot, details: StructureDetails) {
  const wanted = slot.state.type === "idle" ? details.feedItemId : slot.state.type === "ready" ? details.productItemId : null;
  const icon = wanted ? farmIcon(`item-${wanted}`) : null;
  return icon ? { icon, tone: slot.state.type === "ready" ? ("ready" as const) : ("wanted" as const) } : null;
}

/** Where a tended animal stands: beside the Resident, inside the fence. */
function beside(at: readonly [number, number], [[x0, z0], [x1, z1]]: NonNullable<PieceFacts["ground"]>, away: number): [number, number] {
  const middle = [(x0 + x1) / 2, (z0 + z1) / 2] as const;
  const long = Math.hypot(middle[0] - at[0], middle[1] - at[1]) || 1;
  return [at[0] + ((middle[0] - at[0]) / long) * away, at[1] + ((middle[1] - at[1]) / long) * away];
}

function Coop({ details }: { details: StructureDetails }) {
  const { ground, nests, feeder, water, brood } = useFarmPieces().facts("chicken-coop");
  const hens = details.animals ?? [];
  const mother = useRef<Animal | null>(null);
  const yard = ground!;

  const mindOf = (slot: AnimalSlot, index: number): AnimalMind => (hen) => {
    const visitor = details.visitor;
    if (visitor && (visitor.animalId === slot.id || visitor.animalId === null)) return { to: beside(visitor.at, yard, 0.42), face: visitor.at, clips: ["LookAround", "Eat"], hurry: true };
    if (slot.state.type === "idle") {
      // Hungry: at the feeder, looking about for somebody.
      const angle = 2.1 * index + 0.6;
      return { to: [feeder![0] + Math.sin(angle) * 0.36, feeder![2] + Math.cos(angle) * 0.36], face: [feeder![0], feeder![2]], clips: [hen.pick(["Eat", "LookAround", "Call"]), "Idle"] };
    }
    if (slot.state.type === "ready") return hen.random() < 0.7 ? { to: [brood![0] + 0.08 * (index - 1), brood![2] + 0.36 * index], clips: ["LieDown", "Brood", "Brood", "GetUp", "Call"] } : { to: somewhere(hen, yard), clips: ["Flap", "LookAround"] };
    return hen.pick<() => Intent>([
      () => ({ to: somewhere(hen, yard), clips: ["Eat"], times: 2 }),
      () => ({ to: somewhere(hen, yard), clips: ["ScratchGround", "Eat"] }),
      () => ({ to: somewhere(hen, yard), clips: ["Preen", "Idle"] }),
      () => ({ to: [water![0] + 0.24, water![2] - 0.1], face: [water![0], water![2]], clips: ["Drink"] }),
      () => ({ clips: ["LieDown", "Rest", "GetUp"] }),
    ])();
  };
  const followHen = (index: number): AnimalMind => (chick) => {
    const hen = mother.current;
    const angle = 2.2 * index + chick.random(0, 1.5);
    const near: [number, number] = hen ? [hen.x - Math.sin(hen.yaw + angle * 0.4) * 0.28, hen.z - Math.cos(hen.yaw + angle * 0.4) * 0.28] : somewhere(chick, yard);
    return { to: near, hurry: Math.hypot(near[0] - chick.x, near[1] - chick.z) > 0.5, clips: [chick.pick(["Eat", "Idle", "LookAround", "ScratchGround"])] };
  };

  return (
    <>
      <Piece name="chicken-coop" />
      {hens.map((slot, index) => (slot.state.type === "ready" && nests![index] ? <Piece key={slot.id} name="item-egg" position={[nests![index]![0], nests![index]![1] - 0.02, nests![index]![2] + 0.02]} scale={0.82} /> : null))}
      <WithKit>
        {hens.map((slot, index) => (
          <LiveAnimal
            key={slot.id}
            name="hen"
            look={HEN_LOOKS[index % 3]!}
            size={HEN_SIZE}
            at={[-0.3 + 0.4 * index, 0.25 + 0.25 * index, 0.8 * index]}
            mind={mindOf(slot, index)}
            state={`${slot.state.type} ${details.visitor?.animalId === slot.id}`}
            bubble={bubbleFor(slot, details)}
            watch={index === 1 ? (hen) => { mother.current = hen; } : undefined}
          />
        ))}
        {[0, 1, 2].map((index) => (
          <LiveAnimal key={index} name="chick" look="yellow" size={CHICK_SIZE} at={[0.1 + 0.12 * index, 0.7, index]} mind={followHen(index)} />
        ))}
      </WithKit>
    </>
  );
}

function Pasture({ details }: { details: StructureDetails }) {
  const { ground, feeder, water, shelter, churns } = useFarmPieces().facts("cow-pasture") as PieceFacts & { shelter: Point };
  const cows = details.animals ?? [];
  const mother = useRef<Animal | null>(null);
  const yard = ground!;
  const ready = cows.filter((slot) => slot.state.type === "ready").length;

  const mindOf = (slot: AnimalSlot, index: number): AnimalMind => (cow) => {
    const visitor = details.visitor;
    const half: [number, number] = index === 0 ? [0, 0.42] : [0.58, 1];
    if (visitor && (visitor.animalId === slot.id || visitor.animalId === null)) {
      // Broadside on, so that the pail goes under her.
      const [x, z] = beside(visitor.at, yard, 0.42);
      return { to: [x, z], face: [x + (visitor.at[1] - z), z - (visitor.at[0] - x)], clips: ["Idle", "Petted"] };
    }
    if (slot.state.type === "idle") {
      return { to: [feeder![0] - 0.35 + 0.65 * index, feeder![2] + 0.72], face: [feeder![0] - 0.2 + 0.4 * index, feeder![2]], clips: [cow.pick(["LookAround", "Call", "LookAround"]), "Idle"] };
    }
    if (slot.state.type === "ready") return { to: [0.1 + 0.75 * index, 1.02], face: [0.7 + index, 2.4], clips: [cow.pick(["Call", "LookAround", "Idle"]), "Idle"] };
    return cow.pick<() => Intent>([
      () => ({ to: somewhere(cow, yard, half), clips: ["Eat"], times: 2 }),
      () => ({ to: somewhere(cow, yard, half), clips: ["Eat", "LookAround"] }),
      () => ({ clips: ["LieDown", "Rest", "Rest", "GetUp"] }),
      () => ({ to: [water![0] + 0.5, water![2] - 0.05], face: [water![0], water![2]], clips: ["Drink"] }),
      () => ({ to: [shelter[0] + 0.5 * index, shelter[2] + 0.45], clips: ["Groom", "Idle"] }),
    ])();
  };
  const followCow: AnimalMind = (calf) => {
    const cow = mother.current;
    if (!cow) return { clips: ["Idle"] };
    const near: [number, number] = [
      Math.min(yard[1][0], Math.max(yard[0][0], cow.x - Math.sin(cow.yaw + 0.9) * 0.55)),
      Math.min(yard[1][1], Math.max(yard[0][1], cow.z - Math.cos(cow.yaw + 0.9) * 0.55)),
    ];
    return { to: near, hurry: Math.hypot(near[0] - calf.x, near[1] - calf.z) > 0.9, clips: [calf.pick(["Eat", "Idle", "LookAround", "Shake"])] };
  };

  return (
    <>
      <Piece name="cow-pasture" />
      {churns!.slice(0, ready).map((at, index) => <Piece key={index} name="milk-churn" position={at} />)}
      <WithKit>
        {cows.map((slot, index) => (
          <LiveAnimal
            key={slot.id}
            name="cow"
            look={COW_LOOKS[index % 3]!}
            size={COW_SIZE}
            at={[-0.6 + 1.2 * index, 0.3 + 0.35 * index, 0.9 - 1.6 * index]}
            mind={mindOf(slot, index)}
            state={`${slot.state.type} ${details.visitor?.animalId === slot.id}`}
            bubble={bubbleFor(slot, details)}
            watch={index === 0 ? (cow) => { mother.current = cow; } : undefined}
          />
        ))}
        {cows.length ? <LiveAnimal name="calf" look="pied" size={CALF_SIZE} at={[-0.1, 0.7, 0.4]} mind={followCow} /> : null}
      </WithKit>
    </>
  );
}

// ---------------------------------------------------------------- production

function Production({ kind, footprint, status }: { kind: StructureAssetKind; footprint: StructureFootprint; status: StructureProductionStatus }) {
  if (status.type === "idle" || kind === "farm_house") return null;
  // What an animal gives floats over the animal itself.
  const shelter = kind === "chicken_coop" || kind === "cow_pasture";
  const icon = farmIcon(`item-${status.outputItemId}`);
  const y = structureTop(kind) + 0.12;
  return (
    <>
      {status.type === "producing" ? <ProgressBar progress={status.progress} colour={colorForItem(status.outputItemId)} width={Math.min(1.2, Math.max(0.74, footprint.width * 0.5))} y={y - 0.22} /> : null}
      {status.type === "ready" && icon && (!shelter || status.blockedByStorage) ? <Bubble icon={icon} tone={status.blockedByStorage ? "full" : "ready"} position={[0, y + 0.42, 0]} size={0.38} /> : null}
    </>
  );
}

function ProgressBar({ progress, colour, width, y }: { progress: number; colour: string; width: number; y: number }) {
  const fill = Math.max(0.05, width * progress);
  return (
    <Billboard position={[0, y, 0]}>
      <mesh>
        <boxGeometry args={[width + 0.03, 0.095, 0.02]} />
        <meshBasicMaterial color="#fffdf4" toneMapped={false} />
      </mesh>
      <mesh position={[-width / 2 + fill / 2, 0, 0.02]}>
        <boxGeometry args={[fill, 0.06, 0.02]} />
        <meshBasicMaterial color={colour} toneMapped={false} />
      </mesh>
    </Billboard>
  );
}

const PUFFS = 5;

/** Soft puffs that rise, grow and thin out. */
function Smoke({ at, small = false }: { at: Point; small?: boolean }) {
  const kit = useFarmPieces();
  const puffs = useRef<Array<THREE.Mesh | null>>([]);
  const reducedMotion = usePrefersReducedMotion();
  const materials = useMemo(() => Array.from({ length: PUFFS }, () => new THREE.MeshBasicMaterial({ color: "#fffaf0", transparent: true, depthWrite: false })), []);
  const size = small ? 0.45 : 1;
  useFrame(({ clock }) => {
    puffs.current.forEach((puff, index) => {
      if (!puff) return;
      const age = reducedMotion ? (index + 0.5) / PUFFS : (clock.elapsedTime * (small ? 0.7 : 0.32) + index / PUFFS) % 1;
      puff.position.set(at[0] + Math.sin(age * 4 + index) * 0.08 * size + age * 0.22 * size, at[1] + age * 0.95 * size, at[2] - age * 0.1 * size);
      puff.scale.setScalar((0.7 + age * 1.6) * size);
      materials[index]!.opacity = 0.75 * Math.min(1, age * 6) * (1 - age);
    });
  });
  return (
    <>
      {materials.map((material, index) => (
        <mesh key={index} ref={(puff) => { puffs.current[index] = puff; }} geometry={kit.geometry("puff")} material={material} />
      ))}
    </>
  );
}
