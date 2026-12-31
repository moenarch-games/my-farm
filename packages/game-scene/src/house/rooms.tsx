import type { ReactNode } from "react";
import type { CatalogDocument, FarmView } from "@my-farm/contracts";
import type { DecorationDefinition, HouseInteriorRoom, RoomTile } from "@my-farm/game-model/houseInterior";
import { isResidentInsideHouse, residentVisualPresentation } from "@my-farm/game-model/residentTasks";
import { ovenProductionStatus } from "@my-farm/game-model/structureStatus";
import { ResidentPerson } from "../farm/residents";
import { Sunlight } from "../farm/Sunlight";
import { WithKit } from "../kit/Piece";
import { usePrefersReducedMotion } from "../platform";
import { Furniture, furnitureTurn, Oven, RoomSpace, ROOM_TILE } from "./houseRoom";

// The rooms of the farmhouse as both apps show them.

const tileSize = ROOM_TILE;
const kitchenOvenTile: RoomTile = { x: 3, y: 0 };
const kitchenOvenFootprint = { width: 2, height: 1 };
/** People indoors, where a tile is a good stride: about 1.05 tall. */
const residentScale = 0.66;

export type HouseCameraFrame = {
  key: string;
  target: [number, number, number];
  position: [number, number, number];
  zoom: number;
  minZoom: number;
  maxZoom: number;
};

export const HOUSE_CAMERAS = {
  overview: {
    key: "overview",
    target: [0, 0.8, 0],
    position: [7.8, 7.6, 8.4],
    zoom: 46,
    minZoom: 30,
    maxZoom: 92,
  },
  room: {
    key: "room",
    target: [0, 0.45, 0],
    position: [7.8, 7.2, 7.8],
    zoom: 58,
    minZoom: 36,
    maxZoom: 110,
  },
} satisfies Record<"overview" | "room", HouseCameraFrame>;

export function HouseLight() {
  return (
    <>
    <color attach="background" args={["#a9d8dd"]} />
    <hemisphereLight args={["#fffaf0", "#c9b79a", 1.9]} />
    <Sunlight position={[4, 8, 5]} color="#fff1d8" intensity={2} reach={5} mapSize={1024} />
    </>
  );
}

/** The house opened like a doll's: living room and kitchen in front, the bedroom above and behind them. */
export function HouseOverview({ view, upperFloorVisible = true }: { view: FarmView; upperFloorVisible?: boolean }) {
  const roomOf = (id: string) => view.house_interior.rooms.find((entry) => entry.id === id);
  return (
    <group>
      <mesh receiveShadow position={[0, -0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[5.2, 48]} />
        <meshStandardMaterial color="#93cf63" roughness={1} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.02, 0.62]}>
        <boxGeometry args={[6.1, 0.12, 2.5]} />
        <meshStandardMaterial color="#c9bfae" roughness={0.9} />
      </mesh>
      <group position={[-1.44, 0.1, 0.62]} scale={overviewScale}>
        <FurnishedRoom room={roomOf("living_room")} view={view} />
      </group>
      <group position={[1.44, 0.1, 0.62]} scale={overviewScale}>
        <FurnishedRoom room={roomOf("kitchen")} view={view} />
      </group>
      {upperFloorVisible ? (
        <>
          <mesh castShadow receiveShadow position={[0, 0.53, -1.62]}>
            <boxGeometry args={[3, 1.02, 2.1]} />
            <meshStandardMaterial color="#d8332a" roughness={0.85} />
          </mesh>
          <mesh castShadow receiveShadow position={[0, 1.06, -1.62]}>
            <boxGeometry args={[3.12, 0.08, 2.24]} />
            <meshStandardMaterial color="#f8f3e7" roughness={0.9} />
          </mesh>
          <group position={[0, 1.12, -1.62]} scale={overviewScale}>
            <FurnishedRoom room={roomOf("bedroom")} view={view} />
          </group>
        </>
      ) : null}
    </group>
  );
}

/** A room of 8 by 6 tiles, small enough for two to stand side by side in the overview. */
const overviewScale = 0.54;

function FurnishedRoom({ room, view }: { room: HouseInteriorRoom | undefined; view: FarmView }) {
  if (!room) return null;
  return (
    <group>
      <RoomSpace room={room} />
      <WithKit>
        {room.decoration_placements.map((placement) => {
          const size = furnitureSizes[placement.decoration_id];
          if (!size) return null;
          return (
            <group
              key={placement.id}
              position={[(placement.tile.x + size[0] / 2 - room.width / 2) * tileSize, 0, (placement.tile.y + size[1] / 2 - room.height / 2) * tileSize]}
            >
              <Furniture id={placement.decoration_id} turn={furnitureTurn(room, placement.decoration_id, placement.tile)} />
            </group>
          );
        })}
      </WithKit>
      {room.id === "kitchen" ? (
        <group position={ovenPlace(room)}>
          <Oven owned={view.owned_farmhouse_upgrades.includes("oven")} baking={false} ready={null} />
        </group>
      ) : null}
    </group>
  );
}

/** Tiles a piece of furniture takes, for the overview, which has no catalog at hand. */
const furnitureSizes: Record<string, readonly [number, number]> = {
  bed: [3, 2], table: [2, 2], chair: [1, 1], sofa: [3, 1], rug: [3, 2], plant: [1, 1], cabinet: [2, 1], lamp: [1, 1], kitchen_counter: [3, 1],
};

function ovenPlace(room: HouseInteriorRoom): [number, number, number] {
  return [
    (kitchenOvenTile.x + kitchenOvenFootprint.width / 2 - room.width / 2) * tileSize,
    0,
    (kitchenOvenTile.y + kitchenOvenFootprint.height / 2 - room.height / 2) * tileSize,
  ];
}

/** An empty room on its patch of lawn, with the edge it stands on. */
export function RoomShell({
  room,
  gridEnabled = false,
}: {
  room: HouseInteriorRoom;
  gridEnabled?: boolean;
}) {
  const floorWidth = room.width * tileSize;
  const floorHeight = room.height * tileSize;
  return (
    <group>
      <mesh receiveShadow position={[0, -0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[4.4, 48]} />
        <meshStandardMaterial color="#93cf63" roughness={1} />
      </mesh>
      <RoomSpace room={room} />
      {gridEnabled
        ? Array.from({ length: room.width + 1 }, (_, index) => index).map((index) => (
            <mesh
              key={`floor-x-${index}`}
              position={[(index - room.width / 2) * tileSize, 0.012, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <planeGeometry args={[0.026, floorHeight]} />
              <meshBasicMaterial color="#fff7d0" transparent opacity={0.2} depthWrite={false} />
            </mesh>
          ))
        : null}
      {gridEnabled
        ? Array.from({ length: room.height + 1 }, (_, index) => index).map((index) => (
            <mesh
              key={`floor-z-${index}`}
              position={[0, 0.014, (index - room.height / 2) * tileSize]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <planeGeometry args={[floorWidth, 0.026]} />
              <meshBasicMaterial color="#20312b" transparent opacity={0.08} depthWrite={false} />
            </mesh>
          ))
        : null}
      <mesh castShadow receiveShadow position={[0, 0.02, floorHeight / 2 + 0.12]}>
        <boxGeometry args={[floorWidth + 0.44, 0.1, 0.24]} />
        <meshStandardMaterial color="#8a6742" roughness={0.82} />
      </mesh>
      <mesh castShadow receiveShadow position={[floorWidth / 2 + 0.11, 0.02, 0]}>
        <boxGeometry args={[0.22, 0.1, floorHeight]} />
        <meshStandardMaterial color="#8a6742" roughness={0.82} />
      </mesh>
    </group>
  );
}

/** The oven in the kitchen, in the state the Farm says it is in. */
export function OvenWorkstation({ catalog, view, nowMs, room, children }: { catalog: CatalogDocument; view: FarmView; nowMs: number; room: HouseInteriorRoom; children?: ReactNode }) {
  const owned = view.owned_farmhouse_upgrades.includes("oven");
  const status = ovenProductionStatus(catalog, view, nowMs);
  return (
    <group position={ovenPlace(room)}>
      <Oven owned={owned} baking={status.type === "producing" || status.type === "pending"} ready={status.type === "ready" ? status.outputItemId : null} />
      {children}
    </group>
  );
}

/** Whoever works at the oven. */
export function KitchenPeople({ view, nowMs, room, over }: { view: FarmView; nowMs: number; room: HouseInteriorRoom; over?: (resident: FarmView["residents"][number]) => ReactNode }) {
  const reducedMotion = usePrefersReducedMotion();
  const residentsAtOven = view.residents.filter((resident) =>
    isResidentInsideHouse(view, resident.id, nowMs),
  );
  if (residentsAtOven.length === 0) {
    return null;
  }
  const baseX = (kitchenOvenTile.x + kitchenOvenFootprint.width / 2 - room.width / 2) * tileSize;
  const baseZ = (kitchenOvenTile.y + kitchenOvenFootprint.height + 0.4 - room.height / 2) * tileSize;
  return (
    <group>
      {residentsAtOven.map((resident, index) => {
        const presentation = residentVisualPresentation(view, resident.id, nowMs);
        return (
          <group
            key={resident.id}
            position={[baseX + (index - (residentsAtOven.length - 1) / 2) * 0.6, 0, baseZ]}
          >
            <group rotation={[0, Math.PI, 0]}>
              <WithKit>
                <ResidentPerson
                  variant={resident.id === "man" ? "man" : "woman"}
                  order={{ ...presentation, carried: null, animal: null }}
                  scale={residentScale}
                  still={reducedMotion}
                />
              </WithKit>
            </group>
            {over?.(resident)}
          </group>
        );
      })}
    </group>
  );
}

/** One Decoration on its Room Tiles. */
export function PlacedDecoration({
  room,
  decoration,
  tile,
  opacity,
  invalid = false,
  selected = false,
  onActivate,
  children,
}: {
  room: HouseInteriorRoom;
  decoration: DecorationDefinition;
  tile: RoomTile;
  opacity: number;
  invalid?: boolean;
  selected?: boolean;
  onActivate?: () => void;
  children?: ReactNode;
}) {
  const width = decoration.footprint.width * tileSize;
  const height = decoration.footprint.height * tileSize;
  const x = (tile.x + decoration.footprint.width / 2 - room.width / 2) * tileSize;
  const z = (tile.y + decoration.footprint.height / 2 - room.height / 2) * tileSize;
  const preview = opacity < 1;
  return (
    <group position={[x, 0, z]}>
      <WithKit
        fallback={
          <mesh castShadow receiveShadow position={[0, 0.12, 0]}>
            <boxGeometry args={[Math.max(0.18, width - 0.08), 0.24, Math.max(0.18, height - 0.08)]} />
            <meshStandardMaterial color={invalid ? "#b8463d" : "#d7c48a"} roughness={0.78} transparent opacity={opacity} />
          </mesh>
        }
      >
        <Furniture id={decoration.id} turn={furnitureTurn(room, decoration.id, tile)} preview={preview} invalid={invalid} onActivate={onActivate} />
      </WithKit>
      {selected ? (
        <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[Math.max(0.24, width), Math.max(0.24, height)]} />
          <meshBasicMaterial color="#fff7d0" transparent opacity={0.6} depthWrite={false} />
        </mesh>
      ) : null}
      {children}
    </group>
  );
}
