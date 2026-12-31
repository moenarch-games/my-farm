import { useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { use, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import type {
  ResidentFacing,
  ResidentHeldTool,
  ResidentMotionState,
  ResidentVisualActivity,
  ResidentVisualProp,
} from "@my-farm/game-model/residentTasks";
import { loadPeople, type PersonVariant } from "../kit/people";
import { useFarmPieces, WithKit } from "../kit/Piece";
import { ResidentActor, type ResidentOrder } from "../kit/residentActor";
import { usePrefersReducedMotion } from "../platform";

export type FarmResidentPresentation = {
  id: string;
  displayName: string;
  variant: PersonVariant;
  position: [number, number, number];
  state: "idle" | "walking" | "working" | "waiting" | "blocked";
  activity: ResidentVisualActivity;
  prop: ResidentVisualProp;
  heldTool: ResidentHeldTool;
  motion: ResidentMotionState;
  taskLabel: string;
  targetLabel: string;
  selected: boolean;
  blocked: boolean;
  animationPaused: boolean;
  facing: ResidentFacing;
  /** Where the work is (x, z): the Resident turns to it. */
  workAt: [number, number] | null;
  /** The good in the Resident's crate or basket. */
  carried: string | null;
  /** The animal the Resident cares for. */
  animal: ResidentOrder["animal"];
};

/** How large the Farm draws its people: 0.85 of a tile tall. */
const PERSON_SCALE = 0.53;
/** The farm's walking pace is a tile in 0.75 s; a figure catches up a little faster, and jumps if it is far off. */
const CATCH_UP_SPEED = 1.75;
const JUMP_DISTANCE = 2.2;
const TURN_PER_SECOND = 9;

export function FarmResidentFigure({
  resident,
  onSelect,
  children,
}: {
  resident: FarmResidentPresentation;
  onSelect: () => void;
  /** What an app floats over the Resident. */
  children?: ReactNode;
}) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const speed = useRef(0);
  const placed = useRef(false);
  const reducedMotion = usePrefersReducedMotion();
  const still = reducedMotion || resident.animationPaused;

  // The Farm says where a Resident is; the figure goes there on its own feet and looks where it goes.
  useFrame((_, delta) => {
    if (!root.current || !body.current) return;
    const seconds = Math.min(delta, 0.1);
    const [x, y, z] = resident.position;
    const at = root.current.position;
    const dx = x - at.x;
    const dz = z - at.z;
    const distance = Math.hypot(dx, dz);
    let yaw = resident.workAt && Math.hypot(resident.workAt[0] - x, resident.workAt[1] - z) > 0.05
      ? Math.atan2(resident.workAt[0] - x, resident.workAt[1] - z)
      : facingRotation(resident.facing);
    if (!placed.current || still || distance > JUMP_DISTANCE) {
      at.set(x, y, z);
      speed.current = 0;
    } else {
      const step = Math.min(distance, CATCH_UP_SPEED * seconds, distance * (1 - Math.exp(-14 * seconds)) + 0.004);
      if (distance > 1e-4) at.set(at.x + (dx / distance) * step, y, at.z + (dz / distance) * step);
      const now = seconds > 0 ? step / seconds : 0;
      speed.current += (now - speed.current) * Math.min(1, seconds * 12);
      if (speed.current > 0.18 && distance > 0.01) yaw = Math.atan2(dx, dz);
    }
    const turn = Math.atan2(Math.sin(yaw - body.current.rotation.y), Math.cos(yaw - body.current.rotation.y));
    body.current.rotation.y += !placed.current || still ? turn : turn * (1 - Math.exp(-TURN_PER_SECOND * seconds));
    placed.current = true;
  });

  const selectResident = (event: ThreeEvent<MouseEvent | PointerEvent>) => {
    event.stopPropagation();
    onSelect();
  };

  return (
    <group ref={root}>
      <mesh
        position={[0, 0.55, 0]}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={selectResident}
      >
        <boxGeometry args={[0.72, 1.25, 0.72]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <ResidentShadow />
      {resident.selected ? <ResidentSelectionRing /> : null}
      <group ref={body}>
        <WithKit fallback={<PlainResident variant={resident.variant} />}>
          <ResidentPerson order={resident} variant={resident.variant} scale={PERSON_SCALE} speed={speed} still={still} />
        </WithKit>
      </group>
      {children}
    </group>
  );
}

/** A Resident as the toy person that does what the Farm says; `speed` is how fast it goes, in tiles a second. */
export function ResidentPerson({
  order,
  variant,
  scale,
  speed,
  still,
}: {
  order: ResidentOrder;
  variant: PersonVariant;
  scale: number;
  speed?: RefObject<number>;
  still: boolean;
}) {
  const gl = useThree((state) => state.gl);
  const people = use(loadPeople(gl));
  const pieces = useFarmPieces();
  const actor = useMemo(() => new ResidentActor(people, pieces, variant), [people, pieces, variant]);
  useEffect(() => () => actor.dispose(), [actor]);
  useFrame((_, delta) => actor.update(Math.min(delta, 0.1), order, (speed?.current ?? 0) / scale, still));
  return <primitive object={actor.figure} scale={scale} />;
}

function facingRotation(facing: ResidentFacing) {
  switch (facing) {
    case "north":
      return Math.PI;
    case "east":
      return Math.PI / 2;
    case "west":
      return -Math.PI / 2;
    case "south":
      return 0;
  }
}

/** While the people are on their way, or if they never come. */
function PlainResident({ variant }: { variant: PersonVariant }) {
  return (
    <mesh castShadow position={[0, 0.36, 0]}>
      <capsuleGeometry args={[0.13, 0.46, 4, 10]} />
      <meshStandardMaterial color={variant === "woman" ? "#4f8f79" : "#4e74a8"} roughness={0.8} />
    </mesh>
  );
}

function ResidentSelectionRing() {
  return (
    <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.27, 0.36, 28]} />
      <meshBasicMaterial color="#ffd95a" transparent opacity={0.95} depthWrite={false} />
    </mesh>
  );
}

function ResidentShadow() {
  return (
    <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[0.2, 18]} />
      <meshBasicMaterial color="#20312b" transparent opacity={0.16} depthWrite={false} />
    </mesh>
  );
}
