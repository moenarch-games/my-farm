import { Billboard, Text, useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useRef, type JSX } from "react";
import * as THREE from "three";
import type { CropAppearance, CropStage } from "@my-farm/game-model";
import type { StructureFootprint } from "@my-farm/game-model/selectors";
import type { StructureProductionStatus } from "@my-farm/game-model/structureStatus";
import { Piece, WithKit } from "../farmKit/Piece";
import { cropWindRotation } from "./cropPresentation";
import { CropPlants } from "./CropPlants";
import { StructureModel, structureTop, type StructureAssetKind, type StructureDetails } from "./structures";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

export type { StructureAssetKind, StructureDetails } from "./structures";
export type FarmAssetKind = "ground_tile" | "field_plot" | StructureAssetKind;

export type FarmAssetState = {
  selected: boolean;
  blockedByPlacement: boolean;
  movingTarget: boolean;
  productionStatus?: StructureProductionStatus;
  details?: StructureDetails;
  cropItemId?: string;
  cropStage?: CropStage | null;
  cropAppearance?: CropAppearance | null;
  cropWindPhase?: number;
  cropAnimationPaused?: boolean;
};

type FarmAssetProps = {
  kind: FarmAssetKind;
  label: string;
  footprint: StructureFootprint;
  state: FarmAssetState;
};

const highlightColor = "#fff1a8";
const blockedColor = "#ef6a66";
const movingColor = "#fff7c7";

export function FarmAsset({ kind, label, footprint, state }: FarmAssetProps): JSX.Element {
  if (kind === "ground_tile") {
    return <PlacementTile state={state} />;
  }
  if (kind === "field_plot") {
    return <FieldPlotAsset state={state} />;
  }
  return (
    <group>
      <SelectionPlate state={state} width={Math.max(1, footprint.width - 0.02)} depth={Math.max(1, footprint.height - 0.02)} y={0.03} />
      <StructureModel kind={kind} footprint={footprint} status={state.productionStatus ?? { type: "idle" }} details={state.details ?? {}} />
      <StructureLabel label={label} y={structureTop(kind, state.details?.tier) + 0.1} footprint={footprint} />
    </group>
  );
}

/** A tile while something is being placed: free or taken. */
function PlacementTile({ state }: { state: FarmAssetState }) {
  return (
    <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[0.94, 0.94]} />
      <meshBasicMaterial color={state.blockedByPlacement ? blockedColor : movingColor} transparent opacity={state.blockedByPlacement ? 0.5 : 0.42} depthWrite={false} />
    </mesh>
  );
}

const farmArt = (name: string) => `${import.meta.env.BASE_URL}farm-art/${name}`;

function FieldPlotAsset({ state }: { state: FarmAssetState }) {
  const bedColor = state.blockedByPlacement
    ? blockedColor
    : state.selected || state.movingTarget
      ? "#f4ead2"
      : "#8a5a35";

  return (
    <group>
      <mesh castShadow receiveShadow position={[0, 0.035, 0]}>
        <boxGeometry args={[0.9, 0.13, 0.9]} />
        <meshStandardMaterial color={bedColor} roughness={0.9} metalness={0} />
      </mesh>
      <Suspense fallback={
        <mesh receiveShadow position={[0, 0.112, 0]}>
          <boxGeometry args={[0.8, 0.035, 0.8]} />
          <meshStandardMaterial color="#60412d" roughness={1} metalness={0} />
        </mesh>
      }>
        <TilledSoil />
      </Suspense>
      {state.cropAppearance ? (
        <Suspense fallback={null}>
          <CropPlants appearance={state.cropAppearance} windPhase={state.cropWindPhase ?? 0} paused={state.cropAnimationPaused ?? false} />
        </Suspense>
      ) : state.cropItemId && state.cropStage ? (
        <WithKit>
          <KitCrop itemId={state.cropItemId} stage={state.cropStage} windPhase={state.cropWindPhase ?? 0} paused={state.cropAnimationPaused ?? false} />
        </WithKit>
      ) : null}
      <SelectionPlate state={state} width={0.98} depth={0.98} y={0.01} />
    </group>
  );
}

// These texture outputs are built offline by asset-tooling and distributed with the web app.
function TilledSoil() {
  const [color, normal, roughness] = useTexture([
    farmArt("soil-tilled-shallow-color.png"),
    farmArt("soil-tilled-shallow-normal.png"),
    farmArt("soil-tilled-shallow-roughness.png"),
  ]);
  useEffect(() => {
    color.colorSpace = THREE.SRGBColorSpace;
    for (const texture of [color, normal, roughness]) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.needsUpdate = true;
    }
  }, [color, normal, roughness]);
  return (
    <mesh receiveShadow position={[0, 0.112, 0]}>
      <boxGeometry args={[0.8, 0.035, 0.8]} />
      <meshStandardMaterial
        map={color}
        normalMap={normal}
        normalScale={new THREE.Vector2(1, -1)}
        roughnessMap={roughness}
        roughness={1}
        metalness={0}
      />
    </mesh>
  );
}

/** A crop of the `toy-farm` kit: one piece is a whole plot's planting in one stage. */
function KitCrop({ itemId, stage, windPhase, paused }: { itemId: string; stage: CropStage; windPhase: number; paused: boolean }) {
  const plants = useRef<THREE.Mesh>(null);
  const reducedMotion = usePrefersReducedMotion();
  useFrame(({ clock }) => {
    const [pitch, roll] = cropWindRotation(clock.elapsedTime, 0, windPhase, reducedMotion, paused);
    plants.current?.rotation.set(pitch, 0, roll);
  });
  return (
    <group position={[0, 0.128, 0]}>
      <Piece ref={plants} scale={1.18} name={`crop-${itemId}-${stage}`} />
      {stage === "ready" ? <ReadyRing /> : null}
    </group>
  );
}

export function ReadyRing() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.014, 0]}>
      <ringGeometry args={[0.36, 0.42, 32]} />
      <meshBasicMaterial color="#ffdd60" transparent opacity={0.95} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function SelectionPlate({
  state,
  width,
  depth,
  y,
}: {
  state: FarmAssetState;
  width: number;
  depth: number;
  y: number;
}) {
  if (!state.selected && !state.movingTarget && !state.blockedByPlacement) {
    return null;
  }
  const color = state.blockedByPlacement ? "#a9333f" : highlightColor;
  return (
    <mesh position={[0, y, 0]}>
      <boxGeometry args={[width, 0.025, depth]} />
      <meshBasicMaterial color={color} transparent opacity={state.selected ? 0.6 : 0.4} depthWrite={false} />
    </mesh>
  );
}

function StructureLabel({
  label,
  footprint,
  y,
}: {
  label: string;
  footprint: StructureFootprint;
  y: number;
}) {
  return (
    <Billboard position={[0, y, 0]}>
      <Text
        color="#20312b"
        anchorX="center"
        anchorY="middle"
        fontSize={0.18}
        maxWidth={Math.max(1.2, footprint.width * 0.72)}
        outlineColor="#fff7d0"
        outlineWidth={0.025}
      >
        {label}
      </Text>
    </Billboard>
  );
}
