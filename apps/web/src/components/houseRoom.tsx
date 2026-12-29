import { useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type { HouseInteriorRoom } from "@my-farm/game-model/houseInterior";
import { Bubble } from "./farmKit/icons";
import { Copies, HomePiece, Piece, WithKit, type Spot } from "./farmKit/Piece";
import { usePrefersReducedMotion } from "./farmScene/usePrefersReducedMotion";
import { farmIcon } from "./farmIcons";

// The farmhouse from inside: rooms laid tile by tile from the `toy-farm` kit, with real furniture.

export const ROOM_TILE = 0.64;
type RoomLook = { floor: string; wall: string; plain: string };
const LOOKS: Record<string, RoomLook> = {
  living_room: { floor: "home-floor-wood", wall: "home-wall-living", plain: "#d8b06a" },
  kitchen: { floor: "home-floor-tile", wall: "home-wall-kitchen", plain: "#c8d0c4" },
  bedroom: { floor: "home-floor-carpet", wall: "home-wall-bedroom", plain: "#bca3be" },
};
/** Windows on the back wall, by the tile they hang over; the kitchen's leave room for the oven. */
const WINDOWS: Record<string, readonly number[]> = { living_room: [2, 6], kitchen: [1.5, 6.5], bedroom: [2.5, 6.5] };

type RoomSize = Pick<HouseInteriorRoom, "id" | "width" | "height">;

/** Floor and the two walls away from the camera. */
export function RoomSpace({ room }: { room: RoomSize }) {
  const { floor, wall, plain } = LOOKS[room.id] ?? LOOKS.living_room!;
  const wide = room.width * ROOM_TILE;
  const deep = room.height * ROOM_TILE;
  const tiles = useMemo(
    () => Array.from({ length: room.width * room.height }, (_, index): Spot => [((index % room.width) + 0.5) * ROOM_TILE - wide / 2, (Math.floor(index / room.width) + 0.5) * ROOM_TILE - deep / 2]),
    [room.width, room.height, wide, deep],
  );
  const walls = useMemo(
    () => [
      ...Array.from({ length: room.width }, (_, index): Spot => [(index + 0.5) * ROOM_TILE - wide / 2, -deep / 2]),
      ...Array.from({ length: room.height }, (_, index): Spot => [-wide / 2, (index + 0.5) * ROOM_TILE - deep / 2, Math.PI / 2]),
    ],
    [room.width, room.height, wide, deep],
  );
  return (
    <WithKit
      fallback={
        <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[wide, deep]} />
          <meshStandardMaterial color={plain} roughness={0.86} />
        </mesh>
      }
    >
      <Copies home name={floor} spots={tiles} shadow={false} />
      <Copies home name={wall} spots={walls} />
      <mesh position={[-wide / 2 - 0.08, 0.91, -deep / 2 - 0.08]}>
        <boxGeometry args={[0.16, 1.82, 0.16]} />
        <meshStandardMaterial color="#f8f3e7" roughness={0.85} />
      </mesh>
      {(WINDOWS[room.id] ?? []).map((tile) => <HomePiece key={tile} name="home-window" position={[tile * ROOM_TILE - wide / 2, 1.2, -deep / 2 + 0.01]} />)}
      <HomePiece name="home-picture" position={[-wide / 2 + 0.01, 1.2, -0.6]} rotation={[0, Math.PI / 2, 0]} scale={1.2} />
      {room.id === "bedroom" ? null : <HomePiece name="home-window" position={[-wide / 2 + 0.01, 1.2, deep / 2 - 0.95]} rotation={[0, Math.PI / 2, 0]} />}
    </WithKit>
  );
}

const ghost = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.68, roughness: 0.8 });
const refused = new THREE.MeshStandardMaterial({ color: "#d9584c", transparent: true, opacity: 0.7, roughness: 0.8 });

/** One piece of furniture in the middle of its tiles. */
export function Furniture({ id, turn = 0, preview = false, invalid = false, onActivate }: { id: string; turn?: number; preview?: boolean; invalid?: boolean; onActivate?: () => void }) {
  const material = invalid ? refused : preview ? ghost : undefined;
  return (
    <HomePiece
      name={`home-${id}`}
      rotation={[0, turn, 0]}
      {...(material ? { material, castShadow: false } : {})}
      onClick={onActivate ? (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); onActivate(); } : undefined}
    />
  );
}

/** Which way a chair looks: to the nearest table of its room. */
export function furnitureTurn(room: HouseInteriorRoom, id: string, tile: { x: number; y: number }) {
  if (id !== "chair") return 0;
  let turn = 0;
  let nearest = 3.2;
  for (const other of room.decoration_placements) {
    if (other.decoration_id !== "table") continue;
    const dx = other.tile.x + 1 - (tile.x + 0.5);
    const dz = other.tile.y + 1 - (tile.y + 0.5);
    const distance = Math.hypot(dx, dz);
    if (distance >= nearest) continue;
    nearest = distance;
    turn = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? Math.PI / 2 : -Math.PI / 2) : dz > 0 ? 0 : Math.PI;
  }
  return turn;
}

/** The bake oven: a heap of bricks until it is bought, a fire while it bakes, the loaf when it is done. */
export function Oven({ owned, baking, ready }: { owned: boolean; baking: boolean; ready: string | null }) {
  const icon = ready ? farmIcon(`item-${ready}`) : null;
  return (
    <WithKit>
      <HomePiece name={owned ? "home-oven" : "home-oven-locked"} />
      {owned && baking ? <Fire /> : null}
      {owned && ready ? <Piece name={`item-${ready}`} position={[0, 0.18, 0.31]} scale={1.1} /> : null}
      {owned && icon ? <Bubble icon={icon} tone="ready" position={[0, 2.05, 0.2]} size={0.42} /> : null}
    </WithKit>
  );
}

function Fire() {
  const flames = useRef<Array<THREE.Mesh | null>>([]);
  const light = useRef<THREE.PointLight>(null);
  const reducedMotion = usePrefersReducedMotion();
  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const time = clock.elapsedTime;
    flames.current.forEach((flame, index) => flame?.scale.set(1, 0.8 + 0.35 * Math.sin(time * (7 + index * 2.3) + index * 2), 1));
    if (light.current) light.current.intensity = 1.1 + 0.25 * Math.sin(time * 11) + 0.15 * Math.sin(time * 17.3);
  });
  return (
    <group position={[0, 0.19, 0.2]}>
      {([[-0.12, "#ff8b2b", 0.09], [0.0, "#ffc23d", 0.12], [0.12, "#ff7a2a", 0.085]] as const).map(([x, colour, size], index) => (
        <mesh key={index} ref={(flame) => { flames.current[index] = flame; }} position={[x, size, 0]}>
          <coneGeometry args={[size * 0.75, size * 2.2, 7]} />
          <meshBasicMaterial color={colour} toneMapped={false} />
        </mesh>
      ))}
      <pointLight ref={light} color="#ffab52" intensity={1.1} distance={2.4} position={[0, 0.2, 0.35]} />
    </group>
  );
}

/** A door in its frame that opens a little for the hand on it. */
export function Door({ hovered }: { hovered: boolean }) {
  const leaf = useRef<THREE.Mesh>(null);
  const reducedMotion = usePrefersReducedMotion();
  useFrame((_, delta) => {
    if (!leaf.current) return;
    const wanted = hovered ? 0.95 : 0;
    leaf.current.rotation.y += (wanted - leaf.current.rotation.y) * (reducedMotion ? 1 : 1 - Math.exp(-9 * Math.min(delta, 0.1)));
  });
  return (
    <WithKit
      fallback={
        <mesh position={[0, 0.48, 0]}>
          <boxGeometry args={[0.62, 0.96, 0.08]} />
          <meshStandardMaterial color="#a9683b" roughness={0.7} />
        </mesh>
      }
    >
      <HomePiece name="home-door-frame" />
      <HomePiece ref={leaf} name="home-door" position={[-0.3, 0, 0]} />
    </WithKit>
  );
}
