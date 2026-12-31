import { Canvas, useThree } from "@react-three/fiber/native";
import { useLayoutEffect, useMemo, useState } from "react";
import { Dimensions, View } from "react-native";
import * as THREE from "three";
import type { CatalogDocument, FarmView, FieldPlot, Tile } from "@my-farm/contracts";
import {
  computeFarmCameraFrame,
  FARM_CAMERA,
  FarmAsset,
  FarmGrounds,
  FarmPeople,
  farmStructures,
  footprintCenter,
  isSameStructure,
  PlacementPreview,
  plotCrop,
  ResidentPathOverlay,
  SaleCar,
  tileToWorld,
  worldToTile,
  type FarmStructure,
} from "@my-farm/game-scene";
import {
  FARM_GRID_SIZE,
  FARM_HOUSE_FOOTPRINT,
  FARM_HOUSE_TILE,
  currentResidentScenePath,
  isTileAvailableForNewFieldPlot,
  isTileAvailableForNewStructure,
  isTileAvailableForStructure,
  isTileOccupiedForPlacement,
  ovenProductionStatus,
  structureFootprint,
  structureFootprintForSelection,
  type ResidentScenePath,
  type Selection,
  type StructureSelection,
} from "@my-farm/game-model";
import { styles } from "../styles";
import type { ActiveFieldTool, BuildPlacementState, HarvestSweepState, PlantSweepState } from "../types";

type Props = {
  catalog: CatalogDocument;
  view: FarmView;
  nowMs: number;
  selection: Selection;
  activeFieldTool: ActiveFieldTool;
  buildPlacement: BuildPlacementState;
  movingStructure: StructureSelection | null;
  plantSweep: PlantSweepState;
  harvestSweep: HarvestSweepState;
  previewResidentPath: ResidentScenePath | null;
  onSelect(selection: Selection): void;
  onSelectResident(residentId: string): void;
  onPlaceNewStructure(tile: Tile): void;
  onPlaceStructure(tile: Tile): void;
  onStartPlantSweep(plotId: string, pointerId: number): void;
  onEnterPlantSweepPlot(plotId: string): void;
  onStartHarvestSweep(plotId: string, pointerId: number): void;
  onEnterHarvestSweepPlot(plotId: string): void;
};

/** The Farm on a phone: the picture is the web app's, touching it is the phone's. */
export function FarmSceneShell(props: Props) {
  return (
    <View style={styles.scene}>
      <Canvas orthographic camera={FARM_CAMERA} gl={{ antialias: true }} flat shadows>
        <FarmCameraFrameController />
        <FarmBoard {...props} />
      </Canvas>
    </View>
  );
}

function FarmCameraFrameController() {
  const { camera, size } = useThree();
  const dimensions = Dimensions.get("window");
  const frame = useMemo(
    () =>
      computeFarmCameraFrame({
        canvasWidth: size.width || dimensions.width,
        canvasHeight: size.height || dimensions.height,
        gridSize: FARM_GRID_SIZE,
        insets: { top: 52, right: 0, bottom: 124, left: 0 },
        paddingPx: 32,
      }),
    [dimensions.height, dimensions.width, size.height, size.width],
  );

  useLayoutEffect(() => {
    if (!(camera instanceof THREE.OrthographicCamera)) {
      return;
    }
    camera.position.set(...frame.cameraPosition);
    camera.zoom = frame.zoom;
    camera.lookAt(...frame.target);
    camera.updateProjectionMatrix();
  }, [camera, frame]);

  return null;
}

function FarmBoard(props: Props) {
  const { catalog, view, nowMs, selection, buildPlacement, movingStructure, previewResidentPath, onSelect, onSelectResident, onPlaceNewStructure, onPlaceStructure } = props;
  const [hoverTile, setHoverTile] = useState<Tile | null>(null);
  const placing = movingStructure !== null || buildPlacement !== null;
  const place = (tile: Tile) => (movingStructure ? onPlaceStructure(tile) : onPlaceNewStructure(tile));
  const farmhouse: FarmStructure = {
    key: "farmhouse",
    target: { type: "farmhouse" },
    kind: "farm_house",
    name: "Farmhouse",
    label: "Farmhouse",
    tile: FARM_HOUSE_TILE,
    footprint: FARM_HOUSE_FOOTPRINT,
    status: ovenProductionStatus(catalog, view, nowMs),
    details: {},
  };

  return (
    <group>
      <FarmGrounds />
      {placing ? <PlacementTiles view={view} movingStructure={movingStructure} onHoverTile={setHoverTile} onPlace={place} /> : null}
      {view.field_plots.map((plot) => (
        <FieldMesh key={plot.id} {...props} plot={plot} />
      ))}
      {[farmhouse, ...farmStructures(catalog, view, nowMs)].map((structure) => (
        <StructureMesh
          key={structure.key}
          structure={structure}
          selected={isSameStructure(selection, structure.target)}
          moving={isSameStructure(movingStructure, structure.target)}
          placing={placing}
          onSelect={() => onSelect(structure.target)}
        />
      ))}
      <SaleCar view={view} nowMs={nowMs} />
      <ResidentPathOverlay path={previewResidentPath ?? (selection?.type === "resident" ? currentResidentScenePath(view, selection.id, nowMs) : null)} />
      <FarmPeople catalog={catalog} view={view} nowMs={nowMs} selection={selection} onSelectResident={onSelectResident} />
      {movingStructure && hoverTile ? (
        <PlacementPreview tile={hoverTile} footprint={structureFootprintForSelection(view, movingStructure)} valid={isTileAvailableForStructure(view, hoverTile, movingStructure)} />
      ) : buildPlacement && hoverTile ? (
        <PlacementPreview
          tile={hoverTile}
          footprint={buildPlacement.kind === "field_plot" ? { width: 1, height: 1 } : structureFootprint(buildPlacement.kind)}
          valid={buildPlacement.kind === "field_plot" ? isTileAvailableForNewFieldPlot(view, hoverTile) : isTileAvailableForNewStructure(view, hoverTile, buildPlacement.kind)}
        />
      ) : null}
    </group>
  );
}

/** While something is being placed: every tile, free or taken, and one surface over them all that is touched. */
function PlacementTiles({
  view,
  movingStructure,
  onHoverTile,
  onPlace,
}: {
  view: FarmView;
  movingStructure: StructureSelection | null;
  onHoverTile(tile: Tile): void;
  onPlace(tile: Tile): void;
}) {
  const tileAt = ({ x, z }: THREE.Vector3): Tile => {
    const inside = (value: number) => Math.min(FARM_GRID_SIZE - 1, Math.max(0, Math.round(worldToTile(value))));
    return { x: inside(x), y: inside(z) };
  };
  return (
    <>
      {Array.from({ length: FARM_GRID_SIZE * FARM_GRID_SIZE }, (_, index) => {
        const tile = { x: Math.floor(index / FARM_GRID_SIZE), y: index % FARM_GRID_SIZE };
        const occupied = isTileOccupiedForPlacement(view, tile, movingStructure);
        return (
          <group key={index} position={[tileToWorld(tile.x), 0, tileToWorld(tile.y)]}>
            <FarmAsset kind="ground_tile" label="" footprint={{ width: 1, height: 1 }} state={{ selected: false, blockedByPlacement: occupied, movingTarget: !occupied }} />
          </group>
        );
      })}
      <mesh
        position={[0, 0.5, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onPointerDown={(event) => {
          event.stopPropagation();
          onPlace(tileAt(onGround(event.ray)));
        }}
        onPointerMove={(event) => onHoverTile(tileAt(onGround(event.ray)))}
      >
        <planeGeometry args={[FARM_GRID_SIZE, FARM_GRID_SIZE]} />
        <meshBasicMaterial transparent opacity={0.001} depthWrite={false} />
      </mesh>
    </>
  );
}

const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const onGround = (ray: THREE.Ray) => ray.intersectPlane(ground, new THREE.Vector3()) ?? ray.origin;

function FieldMesh({
  plot,
  nowMs,
  selection,
  activeFieldTool,
  buildPlacement,
  movingStructure,
  plantSweep,
  harvestSweep,
  onSelect,
  onStartPlantSweep,
  onEnterPlantSweepPlot,
  onStartHarvestSweep,
  onEnterHarvestSweepPlot,
}: Props & { plot: FieldPlot }) {
  const ready = Boolean(plot.crop && plot.crop.ready_at_ms <= nowMs);
  const swept = (plantSweep?.plotIds.includes(plot.id) ?? false) || (harvestSweep?.plotIds.includes(plot.id) ?? false);
  const pointerId = 1;

  const applyTool = () => {
    if (activeFieldTool.type === "plant") {
      if (plot.crop) {
        return;
      }
      if (plantSweep) {
        onEnterPlantSweepPlot(plot.id);
      } else {
        onStartPlantSweep(plot.id, pointerId);
      }
      return;
    }
    if (activeFieldTool.type === "harvest") {
      if (!plot.crop || !ready) {
        return;
      }
      if (harvestSweep) {
        onEnterHarvestSweepPlot(plot.id);
      } else {
        onStartHarvestSweep(plot.id, pointerId);
      }
    }
  };

  return (
    <group position={[tileToWorld(plot.tile.x), 0.02, tileToWorld(plot.tile.y)]}>
      <FarmAsset
        kind="field_plot"
        label=""
        footprint={{ width: 1, height: 1 }}
        state={{
          selected: selection?.type === "plot" && selection.id === plot.id,
          blockedByPlacement: Boolean(buildPlacement || movingStructure),
          movingTarget: swept,
          ...plotCrop(plot, nowMs),
        }}
      />
      <mesh
        position={[0, 0.24, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onPointerDown={(event) => {
          event.stopPropagation();
          if (activeFieldTool.type !== "default") {
            applyTool();
            return;
          }
          onSelect({ type: "plot", id: plot.id });
        }}
        onPointerMove={() => {
          if (activeFieldTool.type === "plant" && plantSweep && !plot.crop) {
            onEnterPlantSweepPlot(plot.id);
          }
          if (activeFieldTool.type === "harvest" && harvestSweep && ready) {
            onEnterHarvestSweepPlot(plot.id);
          }
        }}
      >
        <planeGeometry args={[0.95, 0.95]} />
        <meshBasicMaterial transparent opacity={0.001} depthWrite={false} />
      </mesh>
    </group>
  );
}

function StructureMesh({ structure, selected, moving, placing, onSelect }: { structure: FarmStructure; selected: boolean; moving: boolean; placing: boolean; onSelect(): void }) {
  const { kind, label, tile, footprint, status, details } = structure;
  const center = footprintCenter(tile, footprint);
  return (
    <group position={[tileToWorld(center.x), 0, tileToWorld(center.y)]}>
      <FarmAsset
        kind={kind}
        label={label}
        footprint={footprint}
        state={{ selected, blockedByPlacement: placing && !moving && kind !== "farm_house", movingTarget: moving, productionStatus: status, details }}
      />
      <mesh
        position={[0, 0.45, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onPointerDown={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      >
        <planeGeometry args={[Math.max(1, footprint.width), Math.max(1, footprint.height)]} />
        <meshBasicMaterial transparent opacity={0.001} depthWrite={false} />
      </mesh>
    </group>
  );
}
