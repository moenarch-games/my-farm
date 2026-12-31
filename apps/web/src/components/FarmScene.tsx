import { Html, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ElementRef } from "react";
import * as THREE from "three";
import type { CatalogDocument, FarmView, FieldPlot, StructureKind, SweepHarvestMode, Tile } from "@my-farm/contracts";
import {
  FARM_GRID_SIZE,
  FARM_HOUSE_FOOTPRINT,
  FARM_HOUSE_TILE,
  isTileOccupiedForPlacement,
  isTileAvailableForNewFieldPlot,
  isTileAvailableForNewStructure,
  isTileAvailableForStructure,
  structureFootprint,
  structureFootprintForSelection,
  type Selection,
  type StructureFootprint,
  type StructureSelection,
} from "@my-farm/game-model/selectors";
import { cropAppearanceLabel } from "@my-farm/game-model";
import { ovenProductionStatus, productionStatusLabel, type StructureProductionStatus } from "@my-farm/game-model/structureStatus";
import { currentResidentScenePath, type ResidentScenePath, type ResidentVisualActivity } from "@my-farm/game-model/residentTasks";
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
  ROAD_Z,
  SALE_CAR_Z,
  SaleCar,
  saleCarX,
  tileToWorld,
  worldToTile,
  type FarmCameraFrame,
  type FarmResidentPresentation,
  type FarmStructure,
  type FarmViewportInsets,
} from "@my-farm/game-scene";
import { HarvestFeedbackLayer } from "./farmScene/HarvestFeedbackLayer";

const CAMERA_PADDING_PX = 32;
const RAYCAST_MATERIAL_OPACITY = 0.001;
const PAN_SCREEN_RIGHT = new THREE.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2);
const PAN_SCREEN_UP = new THREE.Vector3(-0.4082482904638631, 0.8164965809277261, -0.4082482904638631);

type Props = {
  catalog: CatalogDocument;
  view: FarmView;
  nowMs: number;
  visualClockPaused: boolean;
  selection: Selection;
  activeFieldTool: ActiveFieldTool;
  buildPlacement: BuildPlacementState;
  movingStructure: StructureSelection | null;
  plantSweep: PlantSweepState;
  harvestSweep: HarvestSweepState;
  previewResidentPath: ResidentScenePath | null;
  onSelect: (selection: Selection) => void;
  onSelectResident: (residentId: string) => void;
  onOpenFieldMenu: (plotId: string, point: { x: number; y: number }) => void;
  onOpenStructureMenu: (target: StructureSelection, point: { x: number; y: number }) => void;
  onPlaceNewStructure: (tile: Tile) => void;
  onPlaceStructure: (tile: Tile) => void;
  onStartPlantSweep: (plotId: string, pointerId: number) => void;
  onEnterPlantSweepPlot: (plotId: string) => void;
  onStartHarvestSweep: (plotId: string, pointerId: number) => void;
  onKeyboardFieldTool?: (plotId: string) => void;
  onEnterHarvestSweepPlot: (plotId: string) => void;
  onCancelFieldToolAction: () => void;
};

export function FarmScene({
  catalog,
  view,
  nowMs,
  visualClockPaused,
  selection,
  activeFieldTool,
  buildPlacement,
  movingStructure,
  plantSweep,
  harvestSweep,
  previewResidentPath,
  onSelect,
  onOpenFieldMenu,
  onOpenStructureMenu,
  onPlaceNewStructure,
  onPlaceStructure,
  onStartPlantSweep,
  onEnterPlantSweepPlot,
  onStartHarvestSweep,
  onKeyboardFieldTool,
  onEnterHarvestSweepPlot,
  onCancelFieldToolAction,
  onSelectResident,
}: Props) {
  const [hoverTile, setHoverTile] = useState<Tile | null>(null);

  useEffect(() => {
    if (!movingStructure && !buildPlacement) {
      setHoverTile(null);
    }
  }, [buildPlacement, movingStructure]);

  return (
    <Canvas
      className="farm-canvas"
      style={{ position: "absolute", inset: 0, width: "100vw", height: "100vh" }}
      gl={{ preserveDrawingBuffer: true }}
      orthographic
      camera={FARM_CAMERA}
      flat
      shadows
      dpr={[1, 2]}
    >
      <FarmGrounds />
      <FarmCameraController activeFieldTool={activeFieldTool} harvestSweep={harvestSweep} plantSweep={plantSweep} />
      <group>
        <LandMarks />
        <HarvestFeedbackLayer catalog={catalog} view={view} />
        <FarmGround
          view={view}
          buildPlacement={buildPlacement}
          movingStructure={movingStructure}
          onHoverTile={setHoverTile}
          onPlaceNewStructure={onPlaceNewStructure}
          onPlaceStructure={onPlaceStructure}
        />
        {view.field_plots.map((plot) => (
          <FieldMesh
            key={plot.id}
            plot={plot}
            nowMs={nowMs}
            visualClockPaused={visualClockPaused}
            selected={selection?.type === "plot" && selection.id === plot.id}
            activeFieldTool={activeFieldTool}
            buildPlacement={buildPlacement}
            movingStructure={movingStructure}
            plantSweep={plantSweep}
            harvestSweep={harvestSweep}
            onHoverTile={setHoverTile}
            onSelect={onSelect}
            onOpenFieldMenu={onOpenFieldMenu}
            onPlaceNewStructure={onPlaceNewStructure}
            onPlaceStructure={onPlaceStructure}
            onStartPlantSweep={onStartPlantSweep}
            onEnterPlantSweepPlot={onEnterPlantSweepPlot}
            onStartHarvestSweep={onStartHarvestSweep}
            onKeyboardFieldTool={onKeyboardFieldTool}
            onEnterHarvestSweepPlot={onEnterHarvestSweepPlot}
            onCancelFieldToolAction={onCancelFieldToolAction}
          />
        ))}
        <StaticFarmHouse
          catalog={catalog}
          view={view}
          nowMs={nowMs}
          selected={selection?.type === "farmhouse"}
          buildPlacement={buildPlacement}
          movingStructure={movingStructure}
          onSelect={() => onSelect({ type: "farmhouse" })}
          onOpenStructureMenu={onOpenStructureMenu}
          onPlaceNewStructure={onPlaceNewStructure}
          onPlaceStructure={onPlaceStructure}
        />
        {farmStructures(catalog, view, nowMs).map((structure) => (
          <StructureSprite
            key={structure.key}
            structure={structure}
            statusLabel={productionStatusLabel(structure.name, catalog, structure.status)}
            selected={isSameStructure(selection, structure.target)}
            buildPlacement={buildPlacement}
            movingStructure={movingStructure}
            onHoverTile={setHoverTile}
            onOpenStructureMenu={onOpenStructureMenu}
            onPlaceNewStructure={onPlaceNewStructure}
            onPlaceStructure={onPlaceStructure}
            onSelect={() => onSelect(structure.target)}
          />
        ))}
        <SaleCar view={view} nowMs={nowMs} />
        <SaleCarMark view={view} nowMs={nowMs} />
        <ResidentPathOverlay path={previewResidentPath ?? (selection?.type === "resident" ? currentResidentScenePath(view, selection.id, nowMs) : null)} />
        <FarmPeople
          catalog={catalog}
          view={view}
          nowMs={nowMs}
          paused={visualClockPaused}
          selection={selection}
          onSelectResident={onSelectResident}
          over={(resident) => <ResidentMark resident={resident} onSelect={() => onSelectResident(resident.id)} />}
        />
        {movingStructure && hoverTile ? (
          <PlacementPreview
            tile={hoverTile}
            footprint={structureFootprintForSelection(view, movingStructure)}
            valid={isTileAvailableForStructure(view, hoverTile, movingStructure)}
          />
        ) : buildPlacement && hoverTile ? (
          <PlacementPreview
            tile={hoverTile}
            footprint={
              buildPlacement.kind === "field_plot"
                ? { width: 1, height: 1 }
                : structureFootprint(buildPlacement.kind)
            }
            valid={
              buildPlacement.kind === "field_plot"
                ? isTileAvailableForNewFieldPlot(view, hoverTile)
                : isTileAvailableForNewStructure(view, hoverTile, buildPlacement.kind)
            }
          />
        ) : null}
      </group>
    </Canvas>
  );
}

/** What tests and screen readers find of the land. */
function LandMarks() {
  return (
    <>
      <Html position={[-4, 0.24, ROAD_Z]} center zIndexRange={[20, 0]} wrapperClass="farm-scene-marker-wrapper">
        <div className="farm-scene-marker" data-testid="farm-scene-road" aria-label="Farm road" />
      </Html>
      <Html position={[0, 0.24, 5.12]} center zIndexRange={[20, 0]} wrapperClass="farm-scene-marker-wrapper">
        <div className="farm-scene-marker" data-testid="farm-scene-dirt-path" aria-label="Dirt path to Farmhouse" />
      </Html>
      <Html position={[-5, 0.54, ROAD_Z]} center zIndexRange={[25, 0]} wrapperClass="farm-scene-marker-wrapper">
        <div className="farm-scene-marker" data-testid="farm-scene-car" aria-label="Moving car on farm road" />
      </Html>
    </>
  );
}

function SaleCarMark({ view, nowMs }: { view: FarmView; nowMs: number }) {
  const shop = view.farm_shop;
  if (!shop || Math.max(shop.current_sale?.visible_until_ms ?? 0, shop.current_rejection?.visible_until_ms ?? 0) <= nowMs) return null;
  return (
    <Html position={[saleCarX(shop.tile), 0.7, SALE_CAR_Z]} center zIndexRange={[25, 0]} wrapperClass="farm-scene-marker-wrapper">
      <div className="farm-scene-marker" data-testid="farm-shop-sale-car" aria-label="Customer car at Farm Shop" />
    </Html>
  );
}

/** The button over a Resident, and what it is doing while it is selected. */
function ResidentMark({ resident, onSelect }: { resident: FarmResidentPresentation; onSelect: () => void }) {
  return (
    <Html position={[0, 0.96, 0]} center zIndexRange={[110, 0]} wrapperClass="farm-scene-resident-marker-wrapper">
      <div className="farm-scene-resident-ui">
        <button
          type="button"
          className="farm-scene-marker farm-scene-resident-marker"
          data-testid={`farm-scene-resident-${resident.id}`}
          data-resident-state={resident.state}
          data-resident-activity={resident.activity}
          data-resident-prop={resident.prop}
          data-resident-tool={resident.heldTool}
          data-resident-target={resident.targetLabel}
          data-resident-facing={resident.facing}
          aria-label={`${resident.displayName} Farm Resident`}
          aria-pressed={resident.selected}
          onClick={onSelect}
        />
        {resident.selected ? (
          <div
            className={resident.blocked ? "farm-scene-resident-cue farm-scene-resident-cue--blocked" : "farm-scene-resident-cue"}
            data-testid={`farm-scene-resident-cue-${resident.id}`}
            data-resident-blocked={resident.blocked}
          >
            <span className="farm-scene-resident-cue__icon" aria-hidden="true">
              {resident.blocked ? "!" : ACTIVITY_TOKENS[resident.activity]}
            </span>
            <span className="farm-scene-resident-cue__body">
              <strong>{resident.taskLabel}</strong>
              <small>{resident.targetLabel}</small>
            </span>
          </div>
        ) : null}
      </div>
    </Html>
  );
}

const ACTIVITY_TOKENS: Record<ResidentVisualActivity, string> = {
  walking: "Go",
  planting: "Pl",
  harvesting: "Hv",
  picking_up_items: "Cr",
  depositing_inventory: "Cr",
  picking_up_tools: "Tl",
  returning_tools: "Tl",
  starting_oven: "Ov",
  collecting_oven: "Ov",
  feeding_animal: "Fd",
  collecting_animal_product: "An",
  collecting_machine: "Mc",
  waiting: "Wt",
  idle: "Id",
};

function StaticFarmHouse({
  catalog,
  view,
  nowMs,
  selected,
  buildPlacement,
  movingStructure,
  onSelect,
  onOpenStructureMenu,
  onPlaceNewStructure,
  onPlaceStructure,
}: {
  catalog: CatalogDocument;
  view: FarmView;
  nowMs: number;
  selected: boolean;
  buildPlacement: BuildPlacementState;
  movingStructure: StructureSelection | null;
  onSelect: () => void;
  onOpenStructureMenu: (target: StructureSelection, point: { x: number; y: number }) => void;
  onPlaceNewStructure: (tile: Tile) => void;
  onPlaceStructure: (tile: Tile) => void;
}) {
  const center = footprintCenter(FARM_HOUSE_TILE, FARM_HOUSE_FOOTPRINT);
  const productionStatus = ovenProductionStatus(catalog, view, nowMs);
  const statusLabel = productionStatusLabel("Farmhouse Oven", catalog, productionStatus);
  const statusTestId = statusLabel ? `structure-status-${statusId("Farmhouse Oven")}` : null;
  const clearFixedInteraction = (event: React.MouseEvent<HTMLButtonElement> | React.PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const handleFixedClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    clearFixedInteraction(event);
    if (movingStructure) {
      onPlaceStructure(FARM_HOUSE_TILE);
      return;
    }
    if (buildPlacement) {
      onPlaceNewStructure(FARM_HOUSE_TILE);
      return;
    }
    onSelect();
  };

  const handleFixedContextMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    clearFixedInteraction(event);
    onOpenStructureMenu({ type: "farmhouse" }, { x: event.clientX, y: event.clientY });
  };

  return (
    <group position={[tileToWorld(center.x), 0, tileToWorld(center.y)]}>
      <FarmAsset
        kind="farm_house"
        label="Farmhouse"
        footprint={FARM_HOUSE_FOOTPRINT}
        state={{
          selected,
          blockedByPlacement: false,
          movingTarget: false,
          productionStatus,
        }}
      />
      <Html position={[0, 1.1, 0]} center zIndexRange={[95, 0]} wrapperClass="farm-scene-marker-wrapper">
        <div className="farm-scene-marker" data-testid="farm-scene-farm-house" aria-label="Farmhouse" />
      </Html>
      <Html position={[0, 0.62, 0]} center zIndexRange={[100, 0]} wrapperClass="structure-hit-wrapper">
        <button
          className="structure-hit-target"
          type="button"
          tabIndex={-1}
          aria-label="Farmhouse structure"
          style={{
            width: `${farmhouseHitTargetWidth(FARM_HOUSE_FOOTPRINT)}px`,
            height: `${farmhouseHitTargetHeight(FARM_HOUSE_FOOTPRINT)}px`,
          }}
          onClick={handleFixedClick}
          onContextMenu={handleFixedContextMenu}
          onPointerDown={clearFixedInteraction}
        />
      </Html>
      {statusLabel && statusTestId ? (
        <StructureStatusCue
          position={[0, 1.32, 0]}
          status={productionStatus}
          statusLabel={statusLabel}
          statusTestId={statusTestId}
        />
      ) : null}
    </group>
  );
}

type HarvestSweepState = {
  cropId: string;
  harvestMode: SweepHarvestMode;
  plotIds: string[];
  pointerId: number;
} | null;

type PlantSweepState = {
  cropId: string;
  plotIds: string[];
  pointerId: number;
} | null;

type ActiveFieldTool = { type: "default" } | { type: "plant"; cropId: string } | { type: "harvest" };

type BuildPlacementState = {
  kind: StructureKind | "field_plot";
} | null;

function FarmCameraController({
  activeFieldTool,
  harvestSweep,
  plantSweep,
}: {
  activeFieldTool: ActiveFieldTool;
  harvestSweep: HarvestSweepState;
  plantSweep: PlantSweepState;
}) {
  const { camera, gl, invalidate, size } = useThree();
  const controlsRef = useRef<ElementRef<typeof OrbitControls> | null>(null);
  const controlsEnabled = activeFieldTool.type === "default" && !harvestSweep && !plantSweep;
  const frame = useMemo(
    () =>
      computeFarmCameraFrame({
        canvasWidth: size.width,
        canvasHeight: size.height,
        gridSize: FARM_GRID_SIZE,
        insets: readFarmViewportInsets(gl.domElement.closest(".app")),
        paddingPx: CAMERA_PADDING_PX,
      }),
    [gl.domElement, size.height, size.width],
  );

  useLayoutEffect(() => {
    applyFarmCameraFrame(camera, frame);
  }, [camera, frame]);

  useLayoutEffect(() => {
    if (!controlsEnabled || !(camera instanceof THREE.OrthographicCamera)) {
      return;
    }
    let activePointer: { id: number; x: number; y: number } | null = null;

    const isManualPanPointer = (event: PointerEvent) =>
      event.pointerType === "touch" || (event.pointerType === "mouse" && event.button === 2);

    const startManualPan = (event: PointerEvent) => {
      if (!isManualPanPointer(event)) {
        return;
      }
      event.preventDefault();
      activePointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const moveManualPan = (event: PointerEvent) => {
      if (!activePointer || event.pointerId !== activePointer.id) {
        return;
      }
      event.preventDefault();
      const dx = event.clientX - activePointer.x;
      const dy = event.clientY - activePointer.y;
      activePointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      panCamera(camera, controlsRef.current, dx, dy);
      invalidate();
    };
    const stopManualPan = (event: PointerEvent) => {
      if (activePointer?.id === event.pointerId) {
        activePointer = null;
      }
    };

    const canvas = gl.domElement;
    canvas.addEventListener("pointerdown", startManualPan);
    canvas.addEventListener("pointermove", moveManualPan);
    canvas.addEventListener("pointerup", stopManualPan);
    canvas.addEventListener("pointercancel", stopManualPan);
    return () => {
      canvas.removeEventListener("pointerdown", startManualPan);
      canvas.removeEventListener("pointermove", moveManualPan);
      canvas.removeEventListener("pointerup", stopManualPan);
      canvas.removeEventListener("pointercancel", stopManualPan);
    };
  }, [camera, controlsEnabled, gl.domElement, invalidate]);

  return (
    <OrbitControls
      ref={controlsRef}
      enabled={controlsEnabled}
      enableRotate={false}
      enablePan
      enableZoom
      mouseButtons={{
        LEFT: THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      }}
      touches={{
        ONE: THREE.TOUCH.PAN,
        TWO: THREE.TOUCH.DOLLY_PAN,
      }}
      minZoom={frame.minZoom}
      maxZoom={frame.maxZoom}
      target={frame.target}
    />
  );
}

function panCamera(
  camera: THREE.OrthographicCamera,
  controls: { target: THREE.Vector3; update: () => void } | null,
  dx: number,
  dy: number,
) {
  const rightPan = PAN_SCREEN_RIGHT.clone().multiplyScalar(-dx / camera.zoom);
  const upPan = PAN_SCREEN_UP.clone().multiplyScalar(dy / camera.zoom);
  const pan = rightPan.add(upPan);
  camera.position.add(pan);
  controls?.target.add(pan);
  controls?.update();
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
}

function applyFarmCameraFrame(camera: THREE.Camera, frame: FarmCameraFrame) {
  if (!(camera instanceof THREE.OrthographicCamera)) {
    return;
  }
  camera.position.set(...frame.cameraPosition);
  camera.zoom = frame.zoom;
  camera.lookAt(...frame.target);
  camera.updateProjectionMatrix();
}

function readFarmViewportInsets(element: Element | null): FarmViewportInsets {
  if (!element) {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  const styles = window.getComputedStyle(element);
  return {
    top: readCssPx(styles, "--farm-viewport-inset-top"),
    right: readCssPx(styles, "--farm-viewport-inset-right"),
    bottom: readCssPx(styles, "--farm-viewport-inset-bottom"),
    left: readCssPx(styles, "--farm-viewport-inset-left"),
  };
}

function readCssPx(styles: CSSStyleDeclaration, property: string) {
  const value = Number.parseFloat(styles.getPropertyValue(property));
  return Number.isFinite(value) ? value : 0;
}

function FarmGround({
  view,
  buildPlacement,
  movingStructure,
  onHoverTile,
  onPlaceNewStructure,
  onPlaceStructure,
}: {
  view: FarmView;
  buildPlacement: BuildPlacementState;
  movingStructure: StructureSelection | null;
  onHoverTile: (tile: Tile) => void;
  onPlaceNewStructure: (tile: Tile) => void;
  onPlaceStructure: (tile: Tile) => void;
}) {
  const placing = movingStructure !== null || buildPlacement !== null;
  // The lawn itself is one mesh (Lawn); tiles are drawn one by one only while something is being placed.
  const tiles = placing
    ? Array.from({ length: FARM_GRID_SIZE * FARM_GRID_SIZE }, (_, index) => {
        const tile = { x: Math.floor(index / FARM_GRID_SIZE), y: index % FARM_GRID_SIZE };
        const isOccupied = isTileOccupiedForPlacement(view, tile, movingStructure);
        return (
          <group key={`${tile.x}-${tile.y}`} position={[tileToWorld(tile.x), 0, tileToWorld(tile.y)]}>
            <FarmAsset
              kind="ground_tile"
              label=""
              footprint={{ width: 1, height: 1 }}
              state={{ selected: false, blockedByPlacement: isOccupied, movingTarget: !isOccupied }}
            />
            {!isOccupied ? (
              <Html position={[0, 0.32, 0]} center zIndexRange={[90, 0]} wrapperClass="ground-hit-wrapper">
                <button
                  className="ground-hit-target"
                  type="button"
                  tabIndex={-1}
                  aria-label={`Ground tile ${tile.x},${tile.y}`}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (movingStructure) {
                      onPlaceStructure(tile);
                      return;
                    }
                    onPlaceNewStructure(tile);
                  }}
                  onPointerMove={() => {
                    onHoverTile(tile);
                  }}
                />
              </Html>
            ) : null}
          </group>
        );
      })
    : null;
  return (
    <>
      {tiles}
      {placing ? (
        <mesh
          position={[0, 0.16, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          onPointerDown={(event) => {
            if (event.nativeEvent.button !== 0) {
              return;
            }
            const tile = tileFromPointerEvent(event);
            if (!tile) {
              return;
            }
            stop(event);
            event.nativeEvent.preventDefault();
            if (movingStructure) {
              onPlaceStructure(tile);
              return;
            }
            onPlaceNewStructure(tile);
          }}
          onPointerMove={(event) => {
            const tile = tileFromPointerEvent(event);
            if (tile) {
              onHoverTile(tile);
            }
          }}
        >
          <planeGeometry args={[FARM_GRID_SIZE, FARM_GRID_SIZE]} />
          <meshBasicMaterial transparent opacity={RAYCAST_MATERIAL_OPACITY} depthWrite={false} />
        </mesh>
      ) : null}
    </>
  );
}

function FieldMesh({
  plot,
  nowMs,
  visualClockPaused,
  selected,
  activeFieldTool,
  buildPlacement,
  movingStructure,
  plantSweep,
  harvestSweep,
  onHoverTile,
  onSelect,
  onOpenFieldMenu,
  onPlaceNewStructure,
  onPlaceStructure,
  onStartPlantSweep,
  onEnterPlantSweepPlot,
  onStartHarvestSweep,
  onKeyboardFieldTool,
  onEnterHarvestSweepPlot,
  onCancelFieldToolAction,
}: {
  plot: FieldPlot;
  nowMs: number;
  visualClockPaused: boolean;
  selected: boolean;
  activeFieldTool: ActiveFieldTool;
  buildPlacement: BuildPlacementState;
  movingStructure: StructureSelection | null;
  plantSweep: PlantSweepState;
  harvestSweep: HarvestSweepState;
  onHoverTile: (tile: Tile) => void;
  onSelect: (selection: Selection) => void;
  onOpenFieldMenu: (plotId: string, point: { x: number; y: number }) => void;
  onPlaceNewStructure: (tile: Tile) => void;
  onPlaceStructure: (tile: Tile) => void;
  onStartPlantSweep: (plotId: string, pointerId: number) => void;
  onEnterPlantSweepPlot: (plotId: string) => void;
  onStartHarvestSweep: (plotId: string, pointerId: number) => void;
  onKeyboardFieldTool?: (plotId: string) => void;
  onEnterHarvestSweepPlot: (plotId: string) => void;
  onCancelFieldToolAction: () => void;
}) {
  const cropReady = plot.crop ? nowMs >= plot.crop.ready_at_ms : false;
  const crop = plotCrop(plot, nowMs, visualClockPaused);
  const { cropAppearance } = crop;
  const longPressTimer = useRef<number | null>(null);
  const longPressStart = useRef<{ x: number; y: number } | null>(null);
  const ignoreNextClick = useRef(false);
  const blockedByPlacement = movingStructure !== null || buildPlacement !== null;
  const sweptByHarvest = harvestSweep?.plotIds.includes(plot.id) ?? false;
  const sweptByPlant = plantSweep?.plotIds.includes(plot.id) ?? false;
  const fieldToolActive = activeFieldTool.type !== "default";
  const eligibleForHarvestSweep =
    harvestSweep !== null &&
    cropReady &&
    (harvestSweep.harvestMode === "all_crops" || plot.crop?.item_id === harvestSweep.cropId);

  useEffect(() => {
    return () => {
      clearLongPress();
    };
  }, []);

  function clearLongPress() {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    longPressStart.current = null;
    window.removeEventListener("pointermove", handleWindowPointerMove);
    window.removeEventListener("pointerup", clearLongPress);
    window.removeEventListener("pointercancel", clearLongPress);
  }

  function handleWindowPointerMove(event: PointerEvent) {
    if (!longPressStart.current) {
      return;
    }
    const moved = Math.hypot(
      event.clientX - longPressStart.current.x,
      event.clientY - longPressStart.current.y,
    );
    if (moved > 8) {
      clearLongPress();
    }
  }

  function primaryButtonPressed(buttons: number) {
    return (buttons & 1) === 1;
  }

  function cancelActiveFieldTool() {
    clearLongPress();
    ignoreNextClick.current = true;
    onCancelFieldToolAction();
  }

  function applyActiveFieldTool(pointerId: number, buttons: number) {
    if (!primaryButtonPressed(buttons)) {
      return false;
    }
    if (activeFieldTool.type === "plant") {
      if (plot.crop) {
        return true;
      }
      if (plantSweep && plantSweep.pointerId === pointerId) {
        onEnterPlantSweepPlot(plot.id);
      } else {
        onStartPlantSweep(plot.id, pointerId);
      }
      return true;
    }
    if (activeFieldTool.type === "harvest") {
      if (!plot.crop || !cropReady) {
        return true;
      }
      if (harvestSweep && harvestSweep.pointerId === pointerId) {
        if (eligibleForHarvestSweep) {
          onEnterHarvestSweepPlot(plot.id);
        }
      } else {
        onStartHarvestSweep(plot.id, pointerId);
      }
      return true;
    }
    return false;
  }

  const openMenu = (event: ThreeEvent<MouseEvent | PointerEvent>) => {
    stop(event);
    event.nativeEvent.preventDefault();
    if (fieldToolActive) {
      cancelActiveFieldTool();
      return;
    }
    onOpenFieldMenu(plot.id, {
      x: event.nativeEvent.clientX,
      y: event.nativeEvent.clientY,
    });
  };

  const openDomMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (fieldToolActive) {
      cancelActiveFieldTool();
      return;
    }
    onOpenFieldMenu(plot.id, {
      x: event.clientX,
      y: event.clientY,
    });
  };

  const selectFromDom = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (ignoreNextClick.current) {
      ignoreNextClick.current = false;
      event.stopPropagation();
      return;
    }
    if (buildPlacement) {
      clearLongPress();
      event.stopPropagation();
      onPlaceNewStructure(plot.tile);
      return;
    }
    if (movingStructure) {
      clearLongPress();
      event.stopPropagation();
      onPlaceStructure(plot.tile);
      return;
    }
    if (harvestSweep) {
      event.stopPropagation();
      return;
    }
    if (plantSweep || fieldToolActive) {
      event.stopPropagation();
      // detail 0: activated by keyboard (Enter/Space), not a pointer.
      if (fieldToolActive && !plantSweep && event.detail === 0) {
        onKeyboardFieldTool?.(plot.id);
      }
      return;
    }
    clearLongPress();
    event.stopPropagation();
    onSelect({ type: "plot", id: plot.id });
  };

  const startDomPointer = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (buildPlacement) {
      clearLongPress();
      ignoreNextClick.current = true;
      event.preventDefault();
      event.stopPropagation();
      onPlaceNewStructure(plot.tile);
      return;
    }
    if (movingStructure) {
      clearLongPress();
      ignoreNextClick.current = true;
      event.preventDefault();
      event.stopPropagation();
      onPlaceStructure(plot.tile);
      return;
    }
    if (event.button === 2 && fieldToolActive) {
      event.preventDefault();
      event.stopPropagation();
      cancelActiveFieldTool();
      return;
    }
    if (activeFieldTool.type === "plant") {
      event.stopPropagation();
      ignoreNextClick.current = true;
      if (!plot.crop) {
        onStartPlantSweep(plot.id, event.pointerId);
      }
      return;
    }
    if (activeFieldTool.type === "harvest") {
      event.stopPropagation();
      ignoreNextClick.current = true;
      if (plot.crop && cropReady) {
        onStartHarvestSweep(plot.id, event.pointerId);
      }
      return;
    }
    if (event.pointerType !== "touch" && event.pointerType !== "pen") {
      return;
    }
    event.stopPropagation();
    longPressStart.current = {
      x: event.clientX,
      y: event.clientY,
    };
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", clearLongPress);
    window.addEventListener("pointercancel", clearLongPress);
    longPressTimer.current = window.setTimeout(() => {
      if (!longPressStart.current) {
        return;
      }
      ignoreNextClick.current = true;
      onOpenFieldMenu(plot.id, longPressStart.current);
      clearLongPress();
    }, 500);
  };

  return (
    <>
      <group
        position={[tileToWorld(plot.tile.x), 0.02, tileToWorld(plot.tile.y)]}
        onClick={(event) => {
          if (buildPlacement) {
            clearLongPress();
            stop(event);
            onPlaceNewStructure(plot.tile);
            return;
          }
          if (movingStructure) {
            clearLongPress();
            stop(event);
            onPlaceStructure(plot.tile);
            return;
          }
          if (ignoreNextClick.current) {
            ignoreNextClick.current = false;
            stop(event);
            return;
          }
          if (harvestSweep) {
            stop(event);
            return;
          }
          if (plantSweep || fieldToolActive) {
            stop(event);
            return;
          }
          clearLongPress();
          stop(event);
          onSelect({ type: "plot", id: plot.id });
        }}
        onContextMenu={openMenu}
        onPointerDown={(event) => {
          if (buildPlacement) {
            ignoreNextClick.current = true;
            stop(event);
            onPlaceNewStructure(plot.tile);
            return;
          }
          if (movingStructure) {
            ignoreNextClick.current = true;
            stop(event);
            onPlaceStructure(plot.tile);
            return;
          }
          if (event.nativeEvent.button === 2) {
            if (fieldToolActive) {
              stop(event);
              event.nativeEvent.preventDefault();
              cancelActiveFieldTool();
              return;
            }
            openMenu(event);
            return;
          }
          if (activeFieldTool.type === "plant") {
            stop(event);
            ignoreNextClick.current = true;
            if (!plot.crop) {
              onStartPlantSweep(plot.id, event.nativeEvent.pointerId);
            }
            return;
          }
          if (activeFieldTool.type === "harvest") {
            stop(event);
            ignoreNextClick.current = true;
            if (plot.crop && cropReady) {
              onStartHarvestSweep(plot.id, event.nativeEvent.pointerId);
            }
            return;
          }
          if (event.nativeEvent.pointerType !== "touch" && event.nativeEvent.pointerType !== "pen") {
            return;
          }
          stop(event);
          longPressStart.current = {
            x: event.nativeEvent.clientX,
            y: event.nativeEvent.clientY,
          };
          window.addEventListener("pointermove", handleWindowPointerMove);
          window.addEventListener("pointerup", clearLongPress);
          window.addEventListener("pointercancel", clearLongPress);
          longPressTimer.current = window.setTimeout(() => {
            if (!longPressStart.current) {
              return;
            }
            ignoreNextClick.current = true;
            onOpenFieldMenu(plot.id, longPressStart.current);
            clearLongPress();
          }, 500);
        }}
        onPointerMove={(event) => {
          if (applyActiveFieldTool(event.nativeEvent.pointerId, event.nativeEvent.buttons)) {
            stop(event);
            return;
          }
          if (harvestSweep && event.nativeEvent.pointerId === harvestSweep.pointerId) {
            stop(event);
            if (eligibleForHarvestSweep) {
              onEnterHarvestSweepPlot(plot.id);
            }
            return;
          }
          if (plantSweep && event.nativeEvent.pointerId === plantSweep.pointerId) {
            stop(event);
            if (!plot.crop) {
              onEnterPlantSweepPlot(plot.id);
            }
            return;
          }
          if (movingStructure || buildPlacement) {
            onHoverTile(plot.tile);
          }
          if (!longPressStart.current) {
            return;
          }
          const moved = Math.hypot(
            event.nativeEvent.clientX - longPressStart.current.x,
            event.nativeEvent.clientY - longPressStart.current.y,
          );
          if (moved > 8) {
            clearLongPress();
          }
        }}
        onPointerOver={(event) => {
          if (applyActiveFieldTool(event.nativeEvent.pointerId, event.nativeEvent.buttons)) {
            stop(event);
          }
        }}
        onPointerUp={() => {
          clearLongPress();
        }}
        onPointerCancel={() => {
          clearLongPress();
        }}
      >
        <FarmAsset
          kind="field_plot"
          label=""
          footprint={{ width: 1, height: 1 }}
          state={{
            selected,
            blockedByPlacement,
            movingTarget: sweptByHarvest || sweptByPlant,
            ...crop,
          }}
        />
        <mesh position={[0, 0.24, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.95, 0.95]} />
          <meshBasicMaterial transparent opacity={RAYCAST_MATERIAL_OPACITY} depthWrite={false} />
        </mesh>
      </group>
      <Html
        position={[tileToWorld(plot.tile.x), 0.28, tileToWorld(plot.tile.y)]}
        // Keep the hit area on its tile as the camera zooms and rotates.
        transform
        rotation={[-Math.PI / 2, 0, 0]}
        distanceFactor={1}
        zIndexRange={[100, 0]}
        wrapperClass="field-hit-wrapper"
      >
        <button
          className="field-hit-target"
          type="button"
          // Reachable by keyboard while a field tool picks its target.
          tabIndex={fieldToolActive ? 0 : -1}
          aria-label={`Field Plot ${plot.id}`}
          data-crop-appearance={cropAppearanceLabel(cropAppearance)}
          onClick={selectFromDom}
          onContextMenu={openDomMenu}
          onPointerDown={startDomPointer}
          onPointerMove={(event) => {
            if (applyActiveFieldTool(event.pointerId, event.buttons)) {
              event.stopPropagation();
              return;
            }
            if (harvestSweep && event.pointerId === harvestSweep.pointerId) {
              event.stopPropagation();
              if (eligibleForHarvestSweep) {
                onEnterHarvestSweepPlot(plot.id);
              }
              return;
            }
            if (plantSweep && event.pointerId === plantSweep.pointerId) {
              event.stopPropagation();
              if (!plot.crop) {
                onEnterPlantSweepPlot(plot.id);
              }
              return;
            }
            if (movingStructure || buildPlacement) {
              onHoverTile(plot.tile);
            }
          }}
          onPointerOver={(event) => {
            if (applyActiveFieldTool(event.pointerId, event.buttons)) {
              event.stopPropagation();
            }
          }}
          onPointerUp={() => {
            clearLongPress();
          }}
          onPointerCancel={() => {
            clearLongPress();
          }}
        />
      </Html>
    </>
  );
}

function StructureSprite({
  structure,
  statusLabel,
  selected,
  buildPlacement,
  movingStructure,
  onHoverTile,
  onSelect,
  onOpenStructureMenu,
  onPlaceNewStructure,
  onPlaceStructure,
}: {
  structure: FarmStructure;
  statusLabel: string | null;
  selected: boolean;
  buildPlacement: BuildPlacementState;
  movingStructure: StructureSelection | null;
  onHoverTile: (tile: Tile) => void;
  onSelect: () => void;
  onOpenStructureMenu: (target: StructureSelection, point: { x: number; y: number }) => void;
  onPlaceNewStructure: (tile: Tile) => void;
  onPlaceStructure: (tile: Tile) => void;
}) {
  const { target, kind, name, label, tile, footprint, status, details } = structure;
  const isMovingTarget = isSameStructure(movingStructure, target);
  const blockedByPlacement = buildPlacement !== null || (movingStructure !== null && !isMovingTarget);
  const center = footprintCenter(tile, footprint);
  const statusTestId = statusLabel ? `structure-status-${statusId(name)}` : null;
  const longPressTimer = useRef<number | null>(null);
  const longPressStart = useRef<{ x: number; y: number } | null>(null);
  const ignoreNextClick = useRef(false);

  useEffect(() => clearLongPress, []);

  function clearLongPress() {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    longPressStart.current = null;
    window.removeEventListener("pointermove", handleWindowPointerMove);
    window.removeEventListener("pointerup", clearLongPress);
    window.removeEventListener("pointercancel", clearLongPress);
  }

  function handleWindowPointerMove(event: PointerEvent) {
    if (!longPressStart.current) {
      return;
    }
    const moved = Math.hypot(
      event.clientX - longPressStart.current.x,
      event.clientY - longPressStart.current.y,
    );
    if (moved > 8) {
      clearLongPress();
    }
  }

  const openMenu = (event: ThreeEvent<MouseEvent | PointerEvent>) => {
    stop(event);
    event.nativeEvent.preventDefault();
    onOpenStructureMenu(target, {
      x: event.nativeEvent.clientX,
      y: event.nativeEvent.clientY,
    });
  };

  const openDomMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onOpenStructureMenu(target, {
      x: event.clientX,
      y: event.clientY,
    });
  };

  const selectFromDom = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (buildPlacement) {
      clearLongPress();
      event.stopPropagation();
      onPlaceNewStructure(tile);
      return;
    }
    if (movingStructure) {
      clearLongPress();
      event.stopPropagation();
      onPlaceStructure(tile);
      return;
    }
    if (ignoreNextClick.current) {
      ignoreNextClick.current = false;
      event.stopPropagation();
      return;
    }
    clearLongPress();
    event.stopPropagation();
    onSelect();
  };

  const startDomLongPress = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType !== "touch" && event.pointerType !== "pen") {
      return;
    }
    event.stopPropagation();
    longPressStart.current = {
      x: event.clientX,
      y: event.clientY,
    };
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", clearLongPress);
    window.addEventListener("pointercancel", clearLongPress);
    longPressTimer.current = window.setTimeout(() => {
      if (!longPressStart.current) {
        return;
      }
      ignoreNextClick.current = true;
      onOpenStructureMenu(target, longPressStart.current);
      clearLongPress();
    }, 500);
  };

  return (
    <>
      <group
        position={[tileToWorld(center.x), 0, tileToWorld(center.y)]}
        onClick={(event) => {
          if (movingStructure) {
            clearLongPress();
            stop(event);
            onPlaceStructure(tileFromPointerEvent(event) ?? tile);
            return;
          }
          if (buildPlacement) {
            clearLongPress();
            stop(event);
            onPlaceNewStructure(tileFromPointerEvent(event) ?? tile);
            return;
          }
          if (ignoreNextClick.current) {
            ignoreNextClick.current = false;
            stop(event);
            return;
          }
          clearLongPress();
          stop(event);
          onSelect();
        }}
        onContextMenu={openMenu}
        onPointerDown={(event) => {
          if (buildPlacement) {
            stop(event);
            return;
          }
          if (event.nativeEvent.button === 2) {
            openMenu(event);
            return;
          }
          if (event.nativeEvent.pointerType !== "touch" && event.nativeEvent.pointerType !== "pen") {
            return;
          }
          stop(event);
          longPressStart.current = {
            x: event.nativeEvent.clientX,
            y: event.nativeEvent.clientY,
          };
          window.addEventListener("pointermove", handleWindowPointerMove);
          window.addEventListener("pointerup", clearLongPress);
          window.addEventListener("pointercancel", clearLongPress);
          longPressTimer.current = window.setTimeout(() => {
            if (!longPressStart.current) {
              return;
            }
            ignoreNextClick.current = true;
            onOpenStructureMenu(target, longPressStart.current);
            clearLongPress();
          }, 500);
        }}
        onPointerMove={(event) => {
          if (movingStructure || buildPlacement) {
            onHoverTile(tileFromPointerEvent(event) ?? tile);
          }
          if (!longPressStart.current) {
            return;
          }
          const moved = Math.hypot(
            event.nativeEvent.clientX - longPressStart.current.x,
            event.nativeEvent.clientY - longPressStart.current.y,
          );
          if (moved > 8) {
            clearLongPress();
          }
        }}
        onPointerUp={clearLongPress}
        onPointerCancel={clearLongPress}
      >
        <FarmAsset
          kind={kind}
          label={label}
          footprint={footprint}
          state={{
            selected,
            blockedByPlacement,
            movingTarget: isMovingTarget,
            productionStatus: status,
            details,
          }}
        />
        <mesh position={[0, 0.45, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[Math.max(1, footprint.width), Math.max(1, footprint.height)]} />
          <meshBasicMaterial transparent opacity={RAYCAST_MATERIAL_OPACITY} depthWrite={false} />
        </mesh>
      </group>
      <Html
        position={[tileToWorld(center.x), 0.62, tileToWorld(center.y)]}
        center
        zIndexRange={[100, 0]}
        wrapperClass="structure-hit-wrapper"
      >
        <button
          className="structure-hit-target"
          type="button"
          tabIndex={-1}
          aria-label={`${name} structure`}
	          style={{
	            width: `${structureHitTargetWidth(footprint)}px`,
	            height: `${structureHitTargetHeight(footprint)}px`,
	            pointerEvents: movingStructure || buildPlacement ? "none" : "auto",
	          }}
          onClick={selectFromDom}
          onContextMenu={openDomMenu}
          onPointerDown={startDomLongPress}
          onPointerMove={() => {
            if (movingStructure || buildPlacement) {
              onHoverTile(tile);
            }
          }}
          onPointerUp={clearLongPress}
          onPointerCancel={clearLongPress}
        />
      </Html>
      {statusLabel && statusTestId ? (
        <StructureStatusCue
          position={[tileToWorld(center.x), 1.08, tileToWorld(center.y)]}
          status={status}
          statusLabel={statusLabel}
          statusTestId={statusTestId}
        />
      ) : null}
    </>
  );
}

function StructureStatusCue({
  position,
  status,
  statusLabel,
  statusTestId,
}: {
  position: [number, number, number];
  status: StructureProductionStatus;
  statusLabel: string;
  statusTestId: string;
}) {
  return (
    <Html
      position={position}
      center
      zIndexRange={[95, 0]}
      wrapperClass="structure-status-wrapper"
    >
      <div
        className={`structure-status structure-status--${status.type}`}
        data-testid={statusTestId}
        role="img"
        aria-label={statusLabel}
      >
        <span className="structure-status__dot" />
        {status.type === "producing" ? (
          <span
            className="structure-status__progress"
            data-testid={`${statusTestId}-progress`}
            style={{ "--progress": status.progress } as CSSProperties}
          />
        ) : null}
        {status.type === "ready" && status.blockedByStorage ? (
          <span className="structure-status__warning" data-testid={`${statusTestId}-blocked`} />
        ) : null}
      </div>
    </Html>
  );
}

function statusId(label: string) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function stop(event: ThreeEvent<MouseEvent | PointerEvent>) {
  event.stopPropagation();
}

function tileFromPointerEvent(event: ThreeEvent<MouseEvent | PointerEvent>): Tile | null {
  const tile = {
    x: Math.round(worldToTile(event.point.x)),
    y: Math.round(worldToTile(event.point.z)),
  };
  if (tile.x < 0 || tile.x >= FARM_GRID_SIZE || tile.y < 0 || tile.y >= FARM_GRID_SIZE) {
    return null;
  }
  return tile;
}

function structureHitTargetWidth(footprint: StructureFootprint) {
  return 16 + (footprint.width - 1) * 10;
}

function structureHitTargetHeight(footprint: StructureFootprint) {
  return 14 + (footprint.height - 1) * 8;
}

function farmhouseHitTargetWidth(footprint: StructureFootprint) {
  return Math.max(72, structureHitTargetWidth(footprint));
}

function farmhouseHitTargetHeight(footprint: StructureFootprint) {
  return Math.max(56, structureHitTargetHeight(footprint));
}
