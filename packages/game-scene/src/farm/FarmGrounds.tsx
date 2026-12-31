import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import type { Group } from "three";
import type { FarmView, Tile } from "@my-farm/contracts";
import type { ResidentScenePath } from "@my-farm/game-model/residentTasks";
import type { StructureFootprint } from "@my-farm/game-model/selectors";
import { footprintCenter, tileToWorld } from "../coordinates";
import { WithKit } from "../kit/Piece";
import { Car, FarmSurroundings, Lawn, ROAD_Z } from "./environment";
import { Sunlight } from "./Sunlight";

// What both apps put round and over the things on the Farm.

/** How both apps open their canvas. The countryside goes on behind the camera's own place, hence the negative near plane. */
export const FARM_CAMERA = { position: [15, 15, 15] as [number, number, number], zoom: 28, near: -90, far: 160 };

/** Sky, sun and land. */
export function FarmGrounds() {
  return (
    <>
      <color attach="background" args={["#84bf57"]} />
      <hemisphereLight args={["#ffffff", "#d3dcb8", 1.95]} />
      <Sunlight position={[8, 11, 6.5]} color="#fff3dc" intensity={2.15} reach={17} mapSize={2048} />
      <FarmSurroundings />
      <Lawn />
    </>
  );
}

/** A customer's car while the Farm Shop has one: it drives up, stops before the shop and drives on. */
export function SaleCar({ view, nowMs }: { view: FarmView; nowMs: number }) {
  const shop = view.farm_shop;
  const untilMs = Math.max(shop?.current_sale?.visible_until_ms ?? 0, shop?.current_rejection?.visible_until_ms ?? 0);
  return shop && untilMs > nowMs ? <VisitingCar x={saleCarX(shop.tile)} untilMs={untilMs} /> : null;
}

export const saleCarX = (shopTile: Tile) => tileToWorld(shopTile.x + 0.5);
export const SALE_CAR_Z = ROAD_Z - 0.62;

function VisitingCar({ x, untilMs }: { x: number; untilMs: number }) {
  const root = useRef<Group>(null);
  const distance = useRef(0);
  const cameAt = useRef(Date.now());
  useFrame(() => {
    if (!root.current) return;
    const now = Date.now();
    const arriving = 1 - Math.min(1, (now - cameAt.current) / 2_200);
    const leaving = Math.max(0, 1 - Math.max(0, untilMs - now) / 1_800);
    const gone = -9 * arriving * arriving + 12 * leaving * leaving;
    distance.current = gone;
    root.current.position.x = x + gone;
  });
  return (
    <group ref={root} position={[x - 9, 0.01, SALE_CAR_Z]}>
      <WithKit>
        <Car car="car-yellow" distance={distance} />
      </WithKit>
    </group>
  );
}

/** The way a Resident goes or would go. */
export function ResidentPathOverlay({ path }: { path: ResidentScenePath | null }) {
  const linePoints = useMemo(
    () => new Float32Array(path ? path.tiles.flatMap((tile) => [tileToWorld(tile.x), 0.13, tileToWorld(tile.y)]) : []),
    [path],
  );
  if (!path || path.tiles.length < 2) {
    return null;
  }
  return (
    <group>
      <line>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[linePoints, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#20312b" transparent opacity={0.54} linewidth={5} />
      </line>
      <line>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[linePoints, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={path.state === "walking" ? "#f0cb6b" : "#fff7d0"} transparent opacity={0.96} linewidth={2} />
      </line>
      {path.tiles.map((tile, index) => (
        <mesh key={`${tile.x},${tile.y},${index}`} position={[tileToWorld(tile.x), 0.145, tileToWorld(tile.y)]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.08, 16]} />
          <meshBasicMaterial color="#20312b" transparent opacity={0.72} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Where something would come to stand, and whether it may. */
export function PlacementPreview({ tile, footprint, valid }: { tile: Tile; footprint: StructureFootprint; valid: boolean }) {
  const center = footprintCenter(tile, footprint);
  const width = footprint.width - 0.04;
  const height = footprint.height - 0.04;
  const edges = [
    [0, -height / 2, width, 0.06],
    [0, height / 2, width, 0.06],
    [-width / 2, 0, 0.06, height],
    [width / 2, 0, 0.06, height],
  ] as const;
  return (
    <group position={[tileToWorld(center.x), 0.13, tileToWorld(center.y)]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial color={valid ? "#f7f0a3" : "#ff8b80"} transparent opacity={0.2} depthWrite={false} />
      </mesh>
      {edges.map(([x, z, wide, deep], index) => (
        <mesh key={index} position={[x, 0.011, z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[wide, deep]} />
          <meshBasicMaterial color={valid ? "#fff3a8" : "#a9333f"} transparent opacity={0.95} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}
